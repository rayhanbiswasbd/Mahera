<?php
declare(strict_types=1);

namespace Mahera;

use PDO;

// Return only website Purchase actions. Pixel, omni and generic Purchase can overlap.
function campaignPurchase(mixed $list): ?float
{
    if (!is_array($list) || !array_is_list($list)) fail(502,'ক্যাম্পেইনের ফলাফল অসম্পূর্ণ।');
    $amount = null;
    foreach ($list as $action) {
        if (($action['action_type'] ?? null)!=='offsite_conversion.fb_pixel_purchase') continue;
        $value = $action['value'] ?? null;
        if ($amount!==null || (!is_string($value) && !is_int($value) && !is_float($value))
            || !preg_match('/^\d{1,14}(?:\.\d{1,8})?$/D',(string)$value)) {
            fail(502,'কেনাকাটার তথ্য যাচাই করা যায়নি।');
        }
        $amount = (float)$value;
    }
    return $amount;
}

function campaignRatios(array $stats, ?float $rate): array
{
    $spent = $stats['spend'];
    $amount = $rate!==null ? round($spent*$rate,2) : null;
    $shop = $stats['shop'];
    return $stats + [
        'roas'=>$spent>0 && $stats['value']!==null ? round($stats['value']/$spent,2) : null,
        'cpo'=>$stats['purchases']>0 ? round($spent/$stats['purchases'],2) : null,
        'spendBdt'=>$amount,
        'shopRoas'=>$amount>0 && $shop!==null ? round($shop['revenue']/$amount,2) : null,
        'shopCpo'=>$amount!==null && ($shop['orders'] ?? 0)>0 ? round($amount/$shop['orders'],2) : null,
    ];
}

// Apply the store's existing FIFO projection to the orders placed in the
// selected period. Include later settlements, returns and fees for those orders.
final class CampaignCosts
{
    public const EMPTY = [
        'cost'=>0,'loss'=>0,'fees'=>0,'refunds'=>0,'returnExpenses'=>0,'exchangeCost'=>0,
        'recovery'=>0,'missing'=>0,'partial'=>0,'mismatch'=>0,'awaitingFees'=>0,
    ];
    private array $orders = [];
    public array $totals = [];

    public function __construct(PDO $db, string $from, string $to, array $rows)
    {
        if (!$rows || !orderTableExists($db,'order_utm')) return;
        $q = $db->prepare('SELECT u.orderId,u.campaignId FROM order_utm u JOIN orders o ON u.orderId=o.id
            WHERE o.createdAt>=? AND o.createdAt<?');
        $q->execute([orderDay($from),orderDay($to,true)]);
        foreach ($q as $row) {
            $id = $row['campaignId'];
            if (!isset($rows[$id])) continue;
            $this->orders[$row['orderId']] = $id;
            $this->totals[$id] ??= self::EMPTY;
        }
        if ($this->orders) {
            $daily = null;
            businessReport($db,['from'=>'1900-01-01','to'=>businessToday()],true,$daily,$this);
        }
    }

    public function add(array $line, string $field, int $amount, ?string $orderId): void
    {
        if ($orderId!==null && isset($this->orders[$orderId])) {
            $this->totals[$this->orders[$orderId]][$field] += $amount;
        }
    }

    public function order(array $row, array $cases, int $fees, string $from, string $to): void
    {
        $id = $this->orders[$row['id']] ?? null;
        if ($id===null) return;
        $cost = &$this->totals[$id];
        $cost['fees'] += $fees;
        if ($row['status']==='partial') $cost['partial']++;
        if ($row['status']==='delivered' && $row['booked'] && !$fees) $cost['awaitingFees']++;
        foreach ($cases as $case) {
            if ($case['orderStatus']!==(isset($row['partialLosses']) ? 'partial' : $row['status'])) $cost['mismatch']++;
            if ($row['status']==='delivered') $cost['refunds'] += $case['refund'];
            $cost['returnExpenses'] += $case['expense'];
        }
    }
}

function campaignProfit(array $data, array $costs): array
{
    $direct = $costs['cost'] + $costs['loss'] + $costs['fees'] + $costs['refunds']
        + $costs['returnExpenses'] + $costs['exchangeCost'] - $costs['recovery'];
    $valid = $data['shop']!==null && $data['spendBdt']!==null && !$costs['missing']
        && !$costs['partial'] && !$costs['mismatch'];
    return $data + [
        'costs'=>$data['shop']===null ? null : $costs,
        'profit'=>$valid ? round($data['shop']['revenue']-$direct-$data['spendBdt'],2) : null,
    ];
}

// Store thresholds in the ad account's native currency. A normal notification
// poll reads only local snapshots. It never calls Meta or changes an ad.
function campaignWatch(PDO $db, string $id, array $account): array
{
    $watch = ['revision'=>'','budget'=>null,'minRoas'=>null,'maxCpo'=>null,'latest'=>null];
    if (orderTableExists($db,'campaign_watch')) {
        $read = $db->prepare('SELECT revision,limits,latest FROM campaign_watch WHERE accountId=? AND currency=?');
        $read->execute([$id,$account['currency']]);
        if ($row=$read->fetch(PDO::FETCH_ASSOC)) {
            $watch = json_decode($row['limits'],true,8,JSON_THROW_ON_ERROR) + [
                'revision'=>$row['revision'],
                'latest'=>$row['latest'] ? json_decode($row['latest'],true,8,JSON_THROW_ON_ERROR) : null,
            ];
        }
    }
    $date = businessToday();
    $spent = $account['daily'][$date]['spend'] ?? null;
    return $watch + [
        'date'=>$date, 'spent'=>$spent===null ? null : (float)$spent,
        'overBudget'=>$spent!==null && $watch['budget']!==null && (float)$spent>$watch['budget'],
        'checkedAt'=>$account['checkedAt'],
    ];
}

function saveCampaignWatch(PDO $db, string $id, string $version, array $body): array
{
    $limits = [];
    foreach (['budget','minRoas','maxCpo'] as $key) {
        $value = $body[$key] ?? null;
        if (!array_key_exists($key,$body) || ($value!==null &&
            (!is_string($value) || !preg_match('/^\d{1,9}(?:\.\d{1,2})?$/D',$value) || (float)$value<=0))) {
            fail(422,'শূন্যের চেয়ে বড় সীমা দিন বা ঘরটি খালি রাখুন।');
        }
        $limits[$key] = $value===null ? null : (float)$value;
    }
    return writeTransaction($db,static function () use ($db,$id,$version,$body,$limits) {
        $row = facebookAdsRow($db,$id);
        if (!$row || $row['version']!==$version) fail(409,'অ্যাকাউন্ট বদলেছে। পেজ রিফ্রেশ করুন।');
        $account = json_decode($row['snapshot'],true,8,JSON_THROW_ON_ERROR);
        $watch = campaignWatch($db,$id,$account);
        if (($body['revision'] ?? null)!==$watch['revision']) fail(409,'সীমা বদলেছে। পেজ রিফ্রেশ করুন।');
        $db->exec('CREATE TABLE IF NOT EXISTS campaign_watch (
            accountId TEXT PRIMARY KEY, currency TEXT NOT NULL, revision TEXT NOT NULL, limits TEXT NOT NULL, latest TEXT
        )');
        if (!array_filter($limits)) {
            $db->prepare('DELETE FROM campaign_watch WHERE accountId=?')->execute([$id]);
        } else {
            $db->prepare('INSERT INTO campaign_watch(accountId,currency,revision,limits)
                VALUES (?,?,?,?) ON CONFLICT(accountId) DO UPDATE SET currency=excluded.currency,
                    revision=excluded.revision,limits=excluded.limits,latest=NULL')
                ->execute([$id,$account['currency'],bin2hex(random_bytes(16)),json_encode($limits,JSON_FLAGS)]);
        }
        return ['watch'=>campaignWatch($db,$id,$account)];
    });
}

function campaignNotifications(PDO $db): array
{
    if (!orderTableExists($db,'campaign_watch')) return [];
    $out = [];
    foreach (facebookAdsList($db)['accounts'] as $a) {
        $watch = campaignWatch($db,$a['id'],$a);
        if ($watch['overBudget'] || !empty($watch['latest']['count'])) {
            $out[] = ['name'=>$a['name'],'id'=>$a['id'],'currency'=>$a['currency'],'watch'=>$watch];
        }
    }
    return $out;
}

function campaignWarnings(array $watch, array $row): array
{
    $issues = [];
    if ($watch['minRoas']!==null && $row['roas']!==null && $row['roas']<$watch['minRoas']) $issues[]='roas';
    if ($watch['maxCpo']!==null && $row['cpo']!==null && $row['cpo']>$watch['maxCpo']) $issues[]='cpo';
    return $issues;
}

function campaignReport(PDO $db, string $storage, ?array $body, callable $fetch): array
{
    if (!metaPixelSecure()) fail(403,'ক্যাম্পেইন রিপোর্টের জন্য HTTPS ব্যবহার করুন।');
    $today = businessToday();
    if ($body===null) {
        $accounts = [];
        foreach (facebookAdsList($db)['accounts'] as $acct) {
            $accounts[] = array_intersect_key($acct,array_flip(['id','name','currency','version','timezone','bdtRate']))
                + ['watch'=>campaignWatch($db,$acct['id'],$acct)];
        }
        return ['accounts'=>$accounts,'today'=>$today];
    }
    $id = $body['accountId'] ?? null;
    $version = $body['version'] ?? null;
    $configure = ($body['action'] ?? null)==='limits';
    $allowed = $configure ? ['action','accountId','version','revision','budget','minRoas','maxCpo']
        : ['accountId','version','from','to'];
    if (array_diff(array_keys($body),$allowed)
        || !is_string($id) || !preg_match('/^[1-9]\d{0,24}$/D',$id)
        || !is_string($version) || !preg_match('/^[a-f0-9]{32}$/D',$version)) {
        fail(422,'সংযুক্ত বিজ্ঞাপন অ্যাকাউন্ট বেছে নিন।');
    }
    if ($configure) return saveCampaignWatch($db,$id,$version,$body);
    $from = businessDate($body['from'] ?? null,$today);
    $to = businessDate($body['to'] ?? null,$today);
    if ($from>$to || (new \DateTimeImmutable($from))->diff(new \DateTimeImmutable($to))->days>=90) {
        fail(422,'শুরুর তারিখ থেকে সর্বোচ্চ ৯০ দিন বাছুন।');
    }
    $row = facebookAdsRow($db,$id);
    if (!$row || $row['version']!==$version) fail(409,'অ্যাকাউন্ট বদলেছে। পেজ রিফ্রেশ করুন।');
    $account = json_decode($row['snapshot'],true,8,JSON_THROW_ON_ERROR);
    $aligned = in_array($account['timezone'],['Asia/Dhaka','Asia/Dacca'],true);
    $rate = $account['currency']==='BDT' ? 1.0 : (isset($account['bdtRate'])?(float)$account['bdtRate']:null);
    adsCheckExpiry($db,$id);
    $fetch = adsWatchToken($db,$id,$version,$fetch);
    $token = facebookAdsToken($row,$id,$storage.'/facebook-ads.key');
    throttle($db,'campaign-report',12,60);
    $range = ['since'=>$from,'until'=>$to];
    $after = '';
    $seen = $rows = [];
    do {
        // Never accept an upstream paging URL as a destination or return it to the client.
        $result = facebookAdsResponse($fetch($id,$token,true,$range,$after));
        if (!isset($result['data']) || !is_array($result['data']) || !array_is_list($result['data'])) {
            fail(502,'Meta-র ক্যাম্পেইন রিপোর্ট অসম্পূর্ণ।');
        }
        foreach ($result['data'] as $entry) {
            $campaign = $entry['campaign_id'] ?? null;
            $name = $entry['campaign_name'] ?? null;
            if (($entry['account_id'] ?? null)!==$id || !is_string($campaign)
                || !preg_match('/^[1-9]\d{0,24}$/D',$campaign) || isset($rows[$campaign])
                || !is_string($name) || trim($name)==='' || mb_strlen($name)>512 || str_contains($name,$token)
                || ($entry['date_start'] ?? null)!==$from || ($entry['date_stop'] ?? null)!==$to
                || ($entry['account_currency'] ?? null)!==$account['currency']) {
                fail(502,'ক্যাম্পেইনের তারিখ, মুদ্রা বা অ্যাকাউন্ট মেলেনি।');
            }
            $item = ['id'=>$campaign,'name'=>trim($name)];
            foreach (['spend','clicks','impressions'] as $key) {
                $v = $entry[$key] ?? null;
                $pattern = $key==='spend' ? '/^\d{1,12}(?:\.\d{1,8})?$/D' : '/^\d{1,15}$/D';
                if ((!is_string($v) && !is_int($v)) || !preg_match($pattern,(string)$v)) {
                    fail(502,'ক্যাম্পেইনের পরিসংখ্যান অসম্পূর্ণ।');
                }
                $item[$key] = $key==='spend' ? (float)$v : (int)$v;
            }
            $item['purchases'] = campaignPurchase($entry['actions'] ?? []);
            $item['value'] = campaignPurchase($entry['action_values'] ?? []);
            $rows[$campaign] = $item;
        }
        if (empty($result['paging']['next'])) break;
        $after = $result['paging']['cursors']['after'] ?? null;
        if (!is_string($after) || !preg_match('/^[\w.+\/=-]{1,2048}$/D',$after) ||
            isset($seen[$after]) || count($seen)>=4 || !$result['data']) {
            fail(502,'পুরো রিপোর্ট পাওয়া যায়নি। ছোট তারিখসীমা নিয়ে চেষ্টা করুন।');
        }
        $seen[$after]=true;
    } while (true);
    // One read snapshot for UTM counts, payments and FIFO costs. Never hold
    // a database transaction while waiting for Graph.
    $db->beginTransaction();
    try {
        if ((facebookAdsRow($db,$id)['version'] ?? '')!==$version) fail(409,'অ্যাকাউন্ট বদলেছে। আবার রিপোর্ট দেখুন।');
        $matches = utmCampaigns($db,$from,$to);
        $costs = new CampaignCosts($db,$from,$to,$rows);
        $watch = campaignWatch($db,$id,$account);
        $db->commit();
    } catch (\Throwable $e) {
        $db->rollBack();
        throw $e;
    }
    $sum = CampaignCosts::EMPTY;
    $flagged = [];
    $totals = ['spend'=>0,'clicks'=>0,'impressions'=>0,'purchases'=>null,'value'=>null,'shop'=>null];
    $incomplete = false;
    foreach ($rows as $campaign=>$item) {
        $item['shop'] = $matches[$campaign] ?? null;
        foreach (['spend','clicks','impressions','purchases','value'] as $key) {
            if ($item[$key]!==null) $totals[$key] = ($totals[$key] ?? 0)+$item[$key];
        }
        if ($item['purchases']>0 && $item['value']===null) $incomplete=true;
        if ($item['shop']!==null) {
            foreach (['orders','delivered','revenue','cancelled'] as $key) {
                $totals['shop'][$key] = ($totals['shop'][$key] ?? 0) + $item['shop'][$key];
            }
        }
        $rowCosts = $costs->totals[$campaign] ?? CampaignCosts::EMPTY;
        foreach ($rowCosts as $field=>$value) $sum[$field] += $value;
        $calculated = campaignProfit(campaignRatios($item,$aligned ? $rate : null),$rowCosts);
        $calculated['warnings'] = campaignWarnings($watch,$calculated);
        if ($calculated['warnings']) {
            $flagged[] = array_intersect_key($calculated,array_flip(['id','name','roas','cpo','warnings']));
        }
        $rows[$campaign] = $calculated;
    }
    if ($incomplete) $totals['value']=null;
    $totals['spend']=round($totals['spend'],8);
    $checkedAt = gmdate('c');
    if ($watch['minRoas']!==null || $watch['maxCpo']!==null) {
        // Store only the most recent completed evaluation. Settings changes or
        // disconnects cannot resurrect a stale result while requests overlap.
        $latest = compact('from','to','checkedAt') + ['count'=>count($flagged),'items'=>array_slice($flagged,0,5)];
        $save = $db->prepare('UPDATE campaign_watch SET latest=? WHERE accountId=? AND revision=?
            AND EXISTS(SELECT 1 FROM facebook_ads_accounts WHERE account_id=? AND version=?)');
        $save->execute([json_encode($latest,JSON_FLAGS),$id,$watch['revision'],$id,$version]);
        if (!$save->rowCount()) fail(409,'বিজ্ঞাপনের তথ্য বদলেছে। পেজ রিফ্রেশ করুন।');
        $watch['latest'] = $latest;
    }
    return ['from'=>$from,'to'=>$to,'accountId'=>$id,'currency'=>$account['currency'],
        'timezone'=>$account['timezone'],'aligned'=>$aligned,'rate'=>$rate,'checkedAt'=>$checkedAt,'watch'=>$watch,
        'totals'=>campaignProfit(campaignRatios($totals,$aligned ? $rate : null),$sum),'rows'=>array_values($rows)];
}

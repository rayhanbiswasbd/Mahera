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

function campaignReport(PDO $db, string $storage, ?array $body, callable $fetch): array
{
    if (!metaPixelSecure()) fail(403,'ক্যাম্পেইন রিপোর্টের জন্য HTTPS ব্যবহার করুন।');
    $today = businessToday();
    if ($body===null) {
        $accounts = [];
        foreach (facebookAdsList($db)['accounts'] as $acct) {
            $accounts[] = array_intersect_key($acct,array_flip(['id','name','currency','version','timezone','bdtRate']));
        }
        return ['accounts'=>$accounts,'today'=>$today];
    }
    $id = $body['accountId'] ?? null;
    $version = $body['version'] ?? null;
    if (array_diff(array_keys($body),['accountId','version','from','to'])
        || !is_string($id) || !preg_match('/^[1-9]\d{0,24}$/D',$id)
        || !is_string($version) || !preg_match('/^[a-f0-9]{32}$/D',$version)) {
        fail(422,'সংযুক্ত বিজ্ঞাপন অ্যাকাউন্ট বেছে নিন।');
    }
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
    if ((facebookAdsRow($db,$id)['version'] ?? '')!==$version) fail(409,'অ্যাকাউন্ট বদলেছে। আবার রিপোর্ট দেখুন।');

    $matches = utmCampaigns($db,$from,$to);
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
        $rows[$campaign] = campaignRatios($item,$aligned ? $rate : null);
    }
    if ($incomplete) $totals['value']=null;
    $totals['spend']=round($totals['spend'],8);
    return ['from'=>$from,'to'=>$to,'accountId'=>$id,'currency'=>$account['currency'],
        'timezone'=>$account['timezone'],'aligned'=>$aligned,'rate'=>$rate,'checkedAt'=>gmdate('c'),
        'totals'=>campaignRatios($totals,$aligned ? $rate : null),'rows'=>array_values($rows)];
}

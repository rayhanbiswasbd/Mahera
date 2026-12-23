<?php
declare(strict_types=1);

namespace Mahera;

use PDO;

// Only campaign-level assets under the selected OAuth connection are actionable.
// Never forward an arbitrary object, paging URL or mutation supplied by the browser.
const ADS_CONTROL_FIELDS = 'id,account_id,name,objective,status,effective_status,daily_budget,lifetime_budget,updated_time';

function adsControlAccount(PDO $db, string $account, string $version): array
{
    $saved = facebookAdsRow($db,$account);
    if (!$saved || $saved['version']!==$version) fail(409,'বিজ্ঞাপন অ্যাকাউন্ট বদলেছে। তালিকা আবার খুলুন।');
    if (!adsCanManage($db,$account)) fail(403,'ক্যাম্পেইন বদলাতে Facebook থেকে পরিচালনার অনুমতি দিন।');
    return $saved;
}

function adsControlCursor(mixed $value): bool
{
    return is_string($value) && preg_match('~^[a-zA-Z0-9._%+/=-]{1,2048}$~D',$value)===1;
}

// Decimal strings only. Avoid floating-point rounding when setting a real budget.
function adsControlMinor(mixed $amount): string
{
    if (!is_string($amount) || !preg_match('/^([0-9]{1,9})(?:\.([0-9]{1,2}))?$/D',$amount,$m)) {
        fail(422,'দৈনিক বাজেটে দশমিকের পরে সর্বোচ্চ দুই ঘর দিন।');
    }
    $minor = ltrim($m[1].str_pad($m[2] ?? '',2,'0'),'0');
    if ($minor==='') fail(422,'দৈনিক বাজেট শূন্যের বেশি দিন।');
    return $minor;
}

function adsControlMajor(string $minor): string
{
    $digits = str_pad($minor,3,'0',STR_PAD_LEFT);
    return substr($digits,0,-2).'.'.substr($digits,-2);
}

function adsControlRow(mixed $item, string $account, string $currency, #[\SensitiveParameter] string $token): ?array
{
    $id = $item['id'] ?? null;
    $status = $item['status'] ?? null;
    $name = $item['name'] ?? null;
    $effective = $item['effective_status'] ?? null;
    $daily = $item['daily_budget'] ?? '0';
    $lifetime = $item['lifetime_budget'] ?? '0';
    if (!is_string($id) || !preg_match('/^[1-9]\d{0,24}$/D',$id) || ($item['account_id'] ?? null)!==$account
        || !is_string($name) || trim($name)==='' || mb_strlen($name)>512 || str_contains($name,$token)
        || !is_string($item['objective'] ?? null) || !preg_match('/^[A-Z0-9_]{1,80}$/D',$item['objective'])
        || !is_string($effective) || !preg_match('/^[A-Z_]{1,40}$/D',$effective) || str_contains($effective,$token)
        || !is_string($daily) || !preg_match('/^(?:0|[1-9]\d{0,18})$/D',$daily)
        || !is_string($lifetime) || !preg_match('/^(?:0|[1-9]\d{0,18})$/D',$lifetime)) {
        fail(502,'Meta থেকে সঠিক ক্যাম্পেইন পাওয়া যায়নি।');
    }
    if (!in_array($status,['ACTIVE','PAUSED'],true) || in_array($effective,['ARCHIVED','DELETED'],true)) return null;
    // A campaign without its own daily budget may use lifetime or ad set budgets.
    $editable = $daily!=='0' && $lifetime==='0' && in_array($currency,['USD','BDT'],true);
    return ['id'=>$id,'name'=>trim($name),'status'=>$status,'effectiveStatus'=>$effective,
        'dailyBudget'=>$editable ? adsControlMajor($daily) : null,'budgetEditable'=>$editable];
}

function adsControlChange(array $body): array
{
    if (array_key_exists('status',$body) && !array_key_exists('dailyBudget',$body)
        && in_array($body['status'],['ACTIVE','PAUSED'],true)) {
        return ['status'=>$body['status']];
    }
    if (array_key_exists('dailyBudget',$body) && !array_key_exists('status',$body)) {
        return ['daily_budget'=>adsControlMinor($body['dailyBudget'])];
    }
    fail(422,'একবারে শুধু ক্যাম্পেইনের অবস্থা বা দৈনিক বাজেট বদলান।');
}

function adsControls(PDO $db, string $storage, array $body, callable $graph): array
{
    $csrf = $_SESSION['csrf'] ?? null;
    if (!metaPixelSecure() || !is_string($csrf) || $csrf==='') fail(403,'নিরাপদ অ্যাডমিন সেশন থেকে চেষ্টা করুন।');
    $account = $body['accountId'] ?? null;
    $version = $body['version'] ?? null;
    $action = $body['action'] ?? null;
    $keys = match ($action) {
        'list'=>['after'],
        'preview'=>['campaignId','status','dailyBudget'],
        'confirm'=>['ticket','confirm'],
        default=>fail(422,'ক্যাম্পেইনের কাজ বেছে নিন।'),
    };
    if (!is_string($account) || !preg_match('/^[1-9]\d{0,24}$/D',$account)
        || !is_string($version) || !preg_match('/^[a-f0-9]{32}$/D',$version)
        || array_diff(array_keys($body),['accountId','version','action'],$keys)) {
        fail(422,'বিজ্ঞাপন অ্যাকাউন্ট ও অনুরোধ যাচাই করুন।');
    }
    $saved = adsControlAccount($db,$account,$version);
    $currency = json_decode($saved['snapshot'],true,8,JSON_THROW_ON_ERROR)['currency'] ?? null;
    if (!is_string($currency) || !preg_match('/^[A-Z]{3}$/D',$currency)) fail(409,'অ্যাকাউন্টের মুদ্রা যাচাই করুন।');
    $token = facebookAdsToken($saved,$account,$storage.'/facebook-ads.key');
    $graph = adsWatchToken($db,$account,$version,$graph);
    $query = ['fields'=>ADS_CONTROL_FIELDS];
    if ($action==='list') {
        if (isset($body['after'])) {
            if (!adsControlCursor($body['after'])) fail(422,'ক্যাম্পেইন তালিকা আবার খুলুন।');
            $query['after'] = $body['after'];
        }
        throttle($db,'ads-controls-list',30,60);
        $result = facebookAdsResponse($graph('GET',"/act_$account/campaigns",$query+['limit'=>50],$token));
        $data = $result['data'] ?? null;
        if (!is_array($data) || !array_is_list($data) || count($data)>50) fail(502,'ক্যাম্পেইন তালিকা অসম্পূর্ণ।');
        $rows = [];
        foreach ($data as $item) {
            $row = adsControlRow($item,$account,$currency,$token);
            if ($row!==null) $rows[] = $row;
        }
        $after = null;
        if (!empty($result['paging']['next'])) {
            $after = $result['paging']['cursors']['after'] ?? null;
            if (!adsControlCursor($after) || str_contains($after,$token) || $after===($query['after'] ?? null)) {
                fail(502,'ক্যাম্পেইন তালিকার পরের পাতা যাচাই করা যায়নি।');
            }
        }
        // Bind selectable IDs to the account's own campaigns edge. In particular
        // a client cannot send an ad set ID to the generic Graph object endpoint.
        writeTransaction($db,static function () use ($db,$account,$version,$rows) {
            adsControlAccount($db,$account,$version);
            $db->exec('CREATE TABLE IF NOT EXISTS ads_control_intents (
                account TEXT NOT NULL, campaign TEXT NOT NULL, version TEXT NOT NULL, listedUntil INTEGER NOT NULL,
                ticket TEXT UNIQUE, fingerprint TEXT, changeJson TEXT, expires INTEGER,
                busyUntil INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (account,campaign)
            )');
            $db->prepare('DELETE FROM ads_control_intents WHERE listedUntil<=? AND busyUntil<=?')->execute([time(),time()]);
            $save = $db->prepare('INSERT INTO ads_control_intents(account,campaign,version,listedUntil)
                VALUES(?,?,?,?) ON CONFLICT(account,campaign) DO UPDATE SET
                listedUntil=excluded.listedUntil,version=excluded.version,
                ticket=CASE WHEN version=excluded.version THEN ticket ELSE NULL END');
            foreach ($rows as $row) $save->execute([$account,$row['id'],$version,time()+900]);
        });
        return compact('rows','after','currency');
    }

    if ($action==='preview') {
        $campaign = $body['campaignId'] ?? null;
        if (!is_string($campaign) || !preg_match('/^[1-9]\d{0,24}$/D',$campaign)) fail(422,'সঠিক ক্যাম্পেইন বাছুন।');
        $change = array_intersect_key($body,array_flip(['status','dailyBudget']));
        $args = adsControlChange($change);
        if (!orderTableExists($db,'ads_control_intents')) fail(409,'ক্যাম্পেইন তালিকা আবার খুলুন।');
        $listed = $db->prepare('SELECT 1 FROM ads_control_intents WHERE account=? AND version=?
            AND campaign=? AND listedUntil>? AND busyUntil<=?');
        $listed->execute([$account,$version,$campaign,time(),time()]);
        if (!$listed->fetchColumn()) fail(409,'কিছুক্ষণ পর ক্যাম্পেইন তালিকা আবার খুলুন।');
        $listed->closeCursor();
    } else {
        $ticket = $body['ticket'] ?? null;
        if (($body['confirm'] ?? null)!==true || !is_string($ticket) || !preg_match('/^[a-f0-9]{64}$/D',$ticket)) {
            fail(422,'পরিবর্তন মিলিয়ে নিশ্চিত করুন।');
        }
        if (!orderTableExists($db,'ads_control_intents')) fail(409,'পরিবর্তন আবার যাচাই করুন।');
        $hash = hash('sha256',$csrf.':'.$ticket);
        $q = $db->prepare('SELECT campaign,changeJson,fingerprint FROM ads_control_intents
            WHERE account=? AND version=? AND ticket=? AND expires>?');
        $q->execute([$account,$version,$hash,time()]);
        $intent = $q->fetch(PDO::FETCH_ASSOC);
        $q->closeCursor();
        if (!$intent) fail(409,'অনুমোদনের সময় শেষ বা অনুরোধ আগেই পাঠানো হয়েছে। তালিকা রিফ্রেশ করুন।');
        $campaign = $intent['campaign'];
        $args = adsControlChange(json_decode($intent['changeJson'],true,4,JSON_THROW_ON_ERROR));
    }

    throttle($db,'ads-controls-'.$action,15,60);
    $item = facebookAdsResponse($graph('GET',"/$campaign",$query,$token));
    $current = adsControlRow($item,$account,$currency,$token);
    if (!$current || $current['id']!==$campaign) fail(409,'ক্যাম্পেইনটি এখন পরিবর্তনযোগ্য নয়।');
    $fingerprint = hash('sha256',json_encode([$currency,$current,$item['objective'],$item['daily_budget'] ?? null,
        $item['lifetime_budget'] ?? null,$item['updated_time'] ?? null],JSON_FLAGS));
    if ($action==='preview') {
        $proposed = $current;
        if (isset($args['status'])) {
            $proposed['status'] = $args['status'];
        } else {
            if (!$current['budgetEditable']) fail(422,'শুধু USD বা BDT-তে আগে থেকে চালু ক্যাম্পেইনভিত্তিক দৈনিক বাজেট বদলানো যায়।');
            $proposed['dailyBudget'] = adsControlMajor($args['daily_budget']);
        }
        if ($proposed===$current) fail(422,'বর্তমান মান থেকে ভিন্ন মান দিন।');
        $ticket = bin2hex(random_bytes(32));
        $expires = time()+120;
        writeTransaction($db,static function () use ($db,$account,$version,$campaign,$csrf,$ticket,$change,$fingerprint,$expires) {
            adsControlAccount($db,$account,$version);
            $q = $db->prepare('UPDATE ads_control_intents SET ticket=?,fingerprint=?,changeJson=?,expires=?
                WHERE account=? AND version=? AND campaign=? AND listedUntil>? AND busyUntil<=?');
            $q->execute([hash('sha256',$csrf.':'.$ticket),$fingerprint,json_encode($change,JSON_FLAGS),$expires,
                $account,$version,$campaign,time(),time()]);
            if (!$q->rowCount()) fail(409,'ক্যাম্পেইন তালিকা রিফ্রেশ করে আবার চেষ্টা করুন।');
        });
        return compact('ticket','current','proposed','currency')+['expiresAt'=>gmdate('c',$expires)];
    }

    if ($intent['fingerprint']!==$fingerprint) {
        $db->prepare('UPDATE ads_control_intents SET ticket=NULL,changeJson=NULL,fingerprint=NULL,expires=NULL
            WHERE account=? AND version=? AND ticket=?')->execute([$account,$version,$hash]);
        fail(409,'ক্যাম্পেইনের তথ্য বদলেছে। নতুন করে মিলিয়ে নিন।');
    }
    // Consume before dispatch, even if the response gets lost. A concurrent
    // refresh, removal, preview or second confirmation cannot replay this write.
    writeTransaction($db,static function () use ($db,$account,$version,$campaign,$hash,$fingerprint) {
        adsControlAccount($db,$account,$version);
        $take = $db->prepare('UPDATE ads_control_intents SET ticket=NULL,changeJson=NULL,fingerprint=NULL,
            expires=NULL,busyUntil=? WHERE account=? AND version=? AND campaign=? AND ticket=?
            AND fingerprint=? AND expires>? AND busyUntil<=?');
        $take->execute([time()+60,$account,$version,$campaign,$hash,$fingerprint,time(),time()]);
        if (!$take->rowCount()) fail(409,'অনুরোধটি আর সক্রিয় নেই। তালিকা রিফ্রেশ করুন।');
    });
    try {
        $reply = $graph('POST',"/$campaign",$args,$token);
        $ok = ($reply['http'] ?? null)===200 && !isset($reply['body']['error']) && ($reply['body']['success'] ?? null)===true;
    } catch (\Throwable) {
        $ok = false;
    }
    // Unknown outcome: never resend or report success. Keep the short cooldown.
    if (!$ok) fail(502,'Meta থেকে নিশ্চিত উত্তর আসেনি। আবার পাঠানোর আগে Ads Manager-এ ফল ও অনুমতি যাচাই করুন।');
    $db->prepare('UPDATE ads_control_intents SET busyUntil=0 WHERE account=? AND version=? AND campaign=?')
        ->execute([$account,$version,$campaign]);
    return ['ok'=>true];
}

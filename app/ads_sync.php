<?php
declare(strict_types=1);

namespace Mahera;

use PDO;

const ADS_SYNC_MINUTES = 30;

// Use the last successful snapshot from any source, including an owner refresh.
// A reconnected or manually refreshed account never inherits an old retry timer.
function adsSyncPlan(PDO $db): array
{
    $policy = orderTableExists($db,'ads_sync_policy')
        ? $db->query('SELECT * FROM ads_sync_policy WHERE id=1')->fetch(PDO::FETCH_ASSOC) : null;
    $enabled = (bool)($policy['enabled'] ?? false);
    $now = time();
    $leaseUntil = (int)($policy['leaseUntil'] ?? 0);
    $running = $leaseUntil > $now;
    $failures = [];
    if (orderTableExists($db,'ads_sync_failures')) {
        foreach ($db->query('SELECT * FROM ads_sync_failures') as $row) $failures[$row['accountId']] = $row;
    }
    $accounts = facebookAdsList($db)['accounts'];
    $candidate = null;
    $failed = $latest = 0;
    foreach ($accounts as $account) {
        $id = $account['id'];
        $version = $account['version'];
        $checked = (int)strtotime($account['checkedAt']);
        $latest = max($checked,$latest);
        $due = $checked + ADS_SYNC_MINUTES * 60;
        $attempts = 0;
        if (($failures[$id]['version'] ?? null)===$version) {
            $attempts = (int)$failures[$id]['attempts'];
            $due = max($due,(int)$failures[$id]['retryAt']);
            $failed++;
        }
        if (!$candidate || $due < $candidate['due']) $candidate = compact('id','version','attempts','due');
    }
    $state = [
        'enabled'=>$enabled, 'version'=>$policy['version'] ?? '', 'intervalMinutes'=>ADS_SYNC_MINUTES,
        'nextAt'=>$enabled && $candidate ? gmdate('c',max($leaseUntil,$candidate['due'])) : null,
        'checkedAt'=>$latest ? gmdate('c',$latest) : null, 'failed'=>$failed, 'connected'=>count($accounts),
        'running'=>$running, 'updated'=>0,
    ];
    $ready = $enabled && !$running && $candidate && $candidate['due'] <= $now;
    return [$state,$ready ? $candidate : null];
}

function adsSync(PDO $db, string $storage, ?array $body, callable $fetch): array
{
    if (PHP_SAPI!=='cli' && !metaPixelSecure()) fail(403,'সিঙ্কের জন্য HTTPS ব্যবহার করুন।');
    if ($body===null) return adsSyncPlan($db)[0];
    if (($body['action'] ?? null)==='configure') {
        if (array_diff(array_keys($body),['action','version','enabled'])
            || !is_bool($body['enabled'] ?? null) || !is_string($body['version'] ?? null)) {
            fail(422,'স্বয়ংক্রিয় সিঙ্কের সেটিংস যাচাই করুন।');
        }
        return writeTransaction($db,static function () use ($db,$body) {
            if ($body['version']!==adsSyncPlan($db)[0]['version']) fail(409,'সেটিংস বদলেছে। পেজ রিফ্রেশ করুন।');
            $db->exec('CREATE TABLE IF NOT EXISTS ads_sync_policy (
                id INTEGER PRIMARY KEY CHECK (id=1), enabled INTEGER NOT NULL, version TEXT NOT NULL,
                lease TEXT, leaseUntil INTEGER NOT NULL DEFAULT 0
            );
            CREATE TABLE IF NOT EXISTS ads_sync_failures (
                accountId TEXT PRIMARY KEY, version TEXT NOT NULL, attempts INTEGER NOT NULL, retryAt INTEGER NOT NULL
            )');
            $db->prepare('INSERT INTO ads_sync_policy(id,enabled,version) VALUES(1,?,?)
                ON CONFLICT(id) DO UPDATE SET enabled=excluded.enabled,version=excluded.version')
                ->execute([(int)$body['enabled'],bin2hex(random_bytes(16))]);
            return adsSyncPlan($db)[0];
        });
    }
    if ($body!==['action'=>'tick']) fail(422,'সিঙ্কের অনুরোধটি যাচাই করুন।');

    // Share one expiring lease between tabs and cron. The write lock is
    // released before the two read-only HTTP requests for this account.
    [$state,$job] = adsSyncPlan($db);
    if (!$job) return $state;
    $lease = bin2hex(random_bytes(16));
    [$state,$job] = writeTransaction($db,static function () use ($db,$lease) {
        [$state,$job] = adsSyncPlan($db);
        if ($job) {
            $db->prepare('UPDATE ads_sync_policy SET lease=?,leaseUntil=? WHERE id=1')
                ->execute([$lease,time()+90]);
        }
        return [$state,$job];
    });
    if (!$job) return $state;

    $code = 500;
    try {
        // The existing refresh checks version again before committing a new
        // snapshot. An owner disconnect or edit must win over this worker.
        manageFacebookAds($db,$storage,[
            'action'=>'refresh','accountId'=>$job['id'],'version'=>$job['version']
        ],$fetch);
        $code = 200;
    } catch (RequestError $error) {
        $code = $error->getCode();
    } finally {
        writeTransaction($db,static function () use ($db,$job,$lease,$code) {
            $unlock = $db->prepare('UPDATE ads_sync_policy SET lease=NULL,leaseUntil=0 WHERE id=1 AND lease=?');
            $unlock->execute([$lease]);
            if (!$unlock->rowCount()) return;
            $id = $job['id'];
            if ($code===200 || (facebookAdsRow($db,$id)['version'] ?? null)!==$job['version']) {
                $db->prepare('DELETE FROM ads_sync_failures WHERE accountId=?')->execute([$id]);
                return;
            }
            $attempts = min(6,$job['attempts']+1);
            $delay = min(7200,300 * 2 ** ($attempts-1));
            if ($code===429) $delay = max(1800,$delay);
            if (in_array($code,[401,403,422],true)) $delay = 21600;
            $db->prepare('INSERT INTO ads_sync_failures(accountId,version,attempts,retryAt) VALUES(?,?,?,?)
                ON CONFLICT(accountId) DO UPDATE SET version=excluded.version,
                attempts=excluded.attempts,retryAt=excluded.retryAt')
                ->execute([$id,$job['version'],$attempts,time()+$delay]);
        });
    }
    $state = adsSyncPlan($db)[0];
    $state['updated'] = (int)($code===200);
    return $state;
}

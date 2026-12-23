<?php
declare(strict_types=1);

namespace Mahera;

use PDO;
use Throwable;

// Local recovery for this installation. Never export authentication, integration
// credentials or arbitrary SQL. Optional ledger tables can appear after a snapshot.
const BACKUP_TABLES = [
    'orders','manual_orders','partial_deliveries','stock_policy','web_advances','order_reviews','order_followups','order_history','order_utm',
    'coupons','coupon_redemptions','business_dates','business_entries','return_cases','return_adjustments',
    'customer_notes','customer_calls','customer_blocks','steadfast_shipments','steadfast_sync',
    'courier_reconciliations','order_alert_reads',
];
const BACKUP_KEEP = ['daily'=>7,'manual'=>5,'safety'=>3];

function backupPreferences(PDO $db): array
{
    $row = orderTableExists($db,'backup_preferences')
        ? $db->query('SELECT enabled, lastDay, failedAt FROM backup_preferences WHERE id=1')->fetch(PDO::FETCH_ASSOC) : [];
    return ['enabled'=>(bool)($row['enabled'] ?? false), 'lastDay'=>$row['lastDay'] ?? null, 'failedAt'=>$row['failedAt'] ?? null];
}

function backupCopies(string $storage): array
{
    $copies = [];
    foreach (scandir($storage,SCANDIR_SORT_DESCENDING) as $name) {
        if (!preg_match('/^mahera-([0-9]{20}-(daily|manual|safety)-[a-f0-9]{16})\.mab$/D',$name,$m)) continue;
        $path = $storage.'/'.$name;
        if (is_link($path) || !is_file($path)) continue;
        $copies[$m[1]] = ['id'=>$m[1],'kind'=>$m[2],'createdAt'=>gmdate('c',filemtime($path)),'bytes'=>filesize($path)];
    }
    return $copies;
}

function backupColumns(PDO $db): array
{
    $schema = [];
    foreach (BACKUP_TABLES as $table) {
        if (!orderTableExists($db,$table)) continue;
        $schema[$table] = array_column($db->query("PRAGMA table_info($table)")->fetchAll(PDO::FETCH_ASSOC),'name');
    }
    return $schema;
}

function backupKey(string $storage): string
{
    $file = $storage.'/backups.key';
    if (is_link($file)) fail(503,'ব্যাকআপ কী ফাইলটি যাচাই করুন।');
    // A missing key to existing files must never be silently replaced.
    return credentialKey($file, !is_file($file) && !backupCopies($storage));
}

function backupRecords(PDO $db): \Generator
{
    $columns = backupColumns($db);
    $site = siteData($db)['site'];
    yield ['format'=>1, 'tables'=>$columns, 'site'=>$site];
    $count = 0;
    foreach ($columns as $table=>$names) {
        $order = $table==='order_alert_reads' ? 'actor, orderId' : 'rowid';
        $query = $db->query("SELECT * FROM $table ORDER BY $order");
        while ($row=$query->fetch(PDO::FETCH_NUM)) {
            yield [$table,$row];
            $count++;
        }
    }
    yield ['end'=>$count];
}

function backupInvalid(): never
{
    fail(422,'ব্যাকআপটি অসম্পূর্ণ, পরিবর্তিত বা এই দোকানের কী দিয়ে খোলা যায়নি।');
}

// Each line authenticates the file ID and its position. A mandatory terminal
// record detects a truncated archive. Large order histories stream row by row.
function backupRead(PDO $db, string $path, string $id, #[\SensitiveParameter] string $key, bool $restore=false): array
{
    $handle = !is_link($path) ? @fopen($path,'rb') : false;
    if (!$handle) fail(404,'ব্যাকআপটি পাওয়া যায়নি। তালিকা রিফ্রেশ করুন।');
    try {
        $current = backupColumns($db);
        $schema = $prepared = [];
        $orders = $index = 0;
        while (($line=fgets($handle,16777216))!==false) {
            $raw = base64_decode(rtrim($line,"\n"),true);
            if (!$raw || strlen($raw)<29 || !str_ends_with($line,"\n")) backupInvalid();
            $plain = openssl_decrypt(substr($raw,28),'aes-256-gcm',$key,OPENSSL_RAW_DATA,
                substr($raw,0,12),substr($raw,12,16),$id.'/'.$index);
            if ($plain===false) backupInvalid();
            $record = json_decode($plain,true,64,JSON_THROW_ON_ERROR);
            if ($index===0) {
                $schema = $record['tables'] ?? [];
                if (($record['format'] ?? 0)!==1 || !isset($schema['orders'],$record['site'])) backupInvalid();
                foreach ($schema as $name=>$columns) {
                    if (($current[$name] ?? null)!==$columns) fail(409,'ব্যাকআপের সঙ্গে বর্তমান ডেটাবেসের গঠন মিলছে না।');
                }
                try {
                    validateSite($record['site']);
                } catch (\InvalidArgumentException) {
                    fail(409,'দোকানের তথ্য বা সংযুক্ত ছবিগুলো যাচাই করা যায়নি। ছবি ও সাইটের সংস্করণ পরীক্ষা করুন।');
                }
                if ($restore) {
                    // No table or column identifier from a file is executed.
                    foreach (array_reverse($current,true) as $table=>$columns) {
                        $db->exec("DELETE FROM $table");
                        $placeholders = implode(',',array_fill(0,count($columns),'?'));
                        $prepared[$table] = $db->prepare("INSERT INTO $table VALUES ($placeholders)");
                    }
                    $db->prepare('UPDATE settings SET content=?,revision=revision+1 WHERE id=1')
                        ->execute([json_encode($record['site'],JSON_FLAGS)]);
                }
            } elseif (isset($record['end'])) {
                if ($record['end']!==$index-1 || fgetc($handle)!==false || !feof($handle)) backupInvalid();
                return ['orders'=>$orders,'records'=>$record['end']];
            } else {
                [$table,$values] = $record;
                if (!isset($schema[$table]) || !is_array($values) || count($values)!==count($schema[$table])) backupInvalid();
                if ($table==='orders') $orders++;
                if ($restore) {
                    $prepared[$table]->execute($values);
                    if ($prepared[$table]->rowCount()!==1) backupInvalid();
                }
            }
            $index++;
        }
        backupInvalid();
    } finally {
        fclose($handle);
    }
}

// Caller holds a consistent SQLite snapshot or the restore transaction.
function backupCreate(PDO $db, string $storage, string $kind): string
{
    if ($db->query('PRAGMA foreign_key_check')->fetch()!==false) {
        fail(409,'ডেটাবেসে কিছু রেকর্ডের সঙ্গে মূল তথ্য মিলছে না। ব্যাকআপ নেওয়ার আগে তথ্য যাচাই করুন।');
    }
    $key = backupKey($storage);
    $id = (new \DateTimeImmutable())->format('YmdHisu').'-'.$kind.'-'.bin2hex(random_bytes(8));
    $path = $storage.'/mahera-'.$id.'.mab';
    $temp = $path.'.part';
    $fp = @fopen($temp,'xb');
    if (!$fp) fail(503,'ব্যাকআপ লেখার অনুমতি ও খালি জায়গা পরীক্ষা করুন।');
    try {
        foreach (backupRecords($db) as $n=>$row) {
            $iv = random_bytes(12);
            $cipher = openssl_encrypt(json_encode($row,JSON_FLAGS),'aes-256-gcm',$key,OPENSSL_RAW_DATA,$iv,$tag,$id.'/'.$n);
            if ($cipher===false || strlen($tag)!==16) fail(503,'ব্যাকআপ এনক্রিপ্ট করা যায়নি।');
            $line = base64_encode($iv.$tag.$cipher)."\n";
            if (fwrite($fp,$line)!==strlen($line)) fail(503,'ব্যাকআপ সম্পূর্ণ লেখা যায়নি।');
        }
        if (!fflush($fp) || !fsync($fp)) fail(503,'ব্যাকআপ সংরক্ষণ করা যায়নি।');
        fclose($fp);
        backupRead($db,$temp,$id,$key);
        if (!rename($temp,$path)) fail(503,'ব্যাকআপ ফাইল সেভ হয়নি।');
        return $id;
    } finally {
        if (is_resource($fp)) fclose($fp);
        if (is_file($temp)) @unlink($temp);
    }
}

function backupPrune(string $storage, string $kind): void
{
    $retained = 0;
    foreach (backupCopies($storage) as $id=>$copy) {
        if ($copy['kind']!==$kind || ++$retained<=BACKUP_KEEP[$kind]) continue;
        $path = $storage.'/mahera-'.$id.'.mab';
        if (!is_link($path)) @unlink($path);
    }
}

function automaticBackup(PDO $db, string $storage): void
{
    try {
        $prefs = backupPreferences($db);
        $today = businessToday();
        if (!$prefs['enabled'] || $prefs['lastDay']===$today || ($prefs['failedAt'] && strtotime($prefs['failedAt'])>time()-600)) return;
        writeTransaction($db,static function () use ($db,$storage,$today) {
            $prefs = backupPreferences($db);
            if (!$prefs['enabled'] || $prefs['lastDay']===$today) return;
            backupCreate($db,$storage,'daily');
            $db->prepare('UPDATE backup_preferences SET lastDay=?,failedAt=NULL WHERE id=1')->execute([$today]);
            backupPrune($storage,'daily');
        });
    } catch (Throwable) {
        // Never prevent the owner opening the dashboard on a filesystem failure.
        try {
            $db->prepare('UPDATE backup_preferences SET failedAt=? WHERE id=1')->execute([gmdate('c')]);
        } catch (Throwable) {
            error_log('Mahera automatic backup unavailable');
        }
    }
}

function manageBackups(PDO $db, string $storage, #[\SensitiveParameter] ?array $body): array
{
    if ((empty($_SERVER['HTTPS']) || $_SERVER['HTTPS']==='off') && !in_array($_SERVER['REMOTE_ADDR'] ?? '',['127.0.0.1','::1'],true)) {
        fail(403,'ব্যাকআপের জন্য HTTPS ব্যবহার করুন।');
    }
    $result = [];
    if ($body!==null) {
        $action = $body['action'] ?? null;
        $allowed = match ($action) {
            'schedule'=>['action','enabled'], 'create'=>['action'], 'verify'=>['action','id'],
            'restore'=>['action','id','password','confirm'],
            default=>[],
        };
        if (!$allowed || array_diff(array_keys($body),$allowed)) fail(422,'ব্যাকআপের কাজটি যাচাই করুন।');
        if ($action==='schedule') {
            if (!is_bool($body['enabled'] ?? null)) fail(422,'ব্যাকআপ চালু বা বন্ধ বেছে নিন।');
            $db->exec('CREATE TABLE IF NOT EXISTS backup_preferences (
                id INTEGER PRIMARY KEY CHECK (id=1), enabled INTEGER NOT NULL, lastDay TEXT, failedAt TEXT
            )');
            $db->prepare('INSERT INTO backup_preferences(id,enabled) VALUES (1,?)
                ON CONFLICT(id) DO UPDATE SET enabled=excluded.enabled,failedAt=NULL')->execute([(int)$body['enabled']]);
        } elseif ($action==='create') {
            throttle($db,'manual-backup',12,300);
            writeTransaction($db,static function () use ($db,$storage) {
                backupCreate($db,$storage,'manual');
                backupPrune($storage,'manual');
            });
        } else {
            $id = $body['id'] ?? null;
            if (!is_string($id) || !isset(backupCopies($storage)[$id])) fail(404,'ব্যাকআপটি পাওয়া যায়নি।');
            $path = $storage.'/mahera-'.$id.'.mab';
            $key = backupKey($storage);
            if ($action==='verify') {
                throttle($db,'verify-backup',20,300);
                $result['verified'] = backupRead($db,$path,$id,$key);
            } else {
                if (($body['confirm'] ?? null)!==true) fail(422,'রিস্টোর করতে পরিবর্তনটি নিশ্চিত করুন।');
                $password = $body['password'] ?? null;
                $bucket = throttle($db,'backup-restore',5,900);
                $hash = $db->query('SELECT passwordHash FROM settings WHERE id=1')->fetchColumn();
                if (!is_string($hash) || !is_string($password) || strlen($password)>512 || str_contains($password,"\0")
                    || !password_verify($password,$hash)) fail(403,'বর্তমান অ্যাডমিন পাসওয়ার্ড সঠিক নয়।');
                backupRead($db,$path,$id,$key);
                $result['restored'] = writeTransaction($db,static function () use ($db,$hash,$path,$id,$key,$storage) {
                    if ($hash!==$db->query('SELECT passwordHash FROM settings WHERE id=1')->fetchColumn()) {
                        fail(409,'পাসওয়ার্ড বদলেছে। আবার লগইন করুন।');
                    }
                    // Hold one write lock from the safety copy through replacement.
                    backupCreate($db,$storage,'safety');
                    $counts = backupRead($db,$path,$id,$key,true);
                    if (orderTableExists($db,'web_fraud_retries')) $db->exec('DELETE FROM web_fraud_retries');
                    if ($db->query('PRAGMA quick_check')->fetchColumn()!=='ok'
                        || $db->query('PRAGMA foreign_key_check')->fetch()!==false) backupInvalid();
                    return $counts;
                });
                $db->prepare('DELETE FROM limits WHERE bucket=?')->execute([$bucket]);
                backupPrune($storage,'safety');
            }
        }
    }
    return $result + backupPreferences($db) + ['copies'=>array_values(backupCopies($storage)), 'keep'=>BACKUP_KEEP];
}

// An optional host scheduler can run the same opt-in daily job without a logged-in browser.
// Do not expose a public cron endpoint or create a new store if given a wrong path.
if (PHP_SAPI==='cli' && realpath($_SERVER['SCRIPT_FILENAME'] ?? '')===__FILE__) {
    if ($argc!==2 || $argv[1]!=='--daily') {
        fwrite(STDERR,"Usage: php app/backups.php --daily\n");
        exit(2);
    }
    define('MAHERA_RENDER',true);
    require_once __DIR__.'/api.php';
    try {
        $storage = getenv('MAHERA_STORAGE') ?: dirname(__DIR__).'/storage';
        if (!is_file($storage.'/mahera.sqlite')) throw new \RuntimeException();
        $db = database($storage);
        if (!backupPreferences($db)['enabled']) {
            fwrite(STDOUT,"Daily backup disabled.\n");
            exit(0);
        }
        automaticBackup($db,$storage);
        if (backupPreferences($db)['lastDay']!==businessToday()) throw new \RuntimeException();
        fwrite(STDOUT,"Daily backup ready.\n");
    } catch (Throwable) {
        fwrite(STDERR,"Daily backup unavailable. Check the storage location and backup settings.\n");
        exit(1);
    }
}

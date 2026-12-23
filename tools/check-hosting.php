<?php
// Optional CLI-only host check. Does not open shop data or contact any service.
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
$root = dirname(__DIR__);
$failed = 0;
$optional = 0;
function result($name, $ok, $required = true) {
    global $failed, $optional;
    if (!$ok) {
        if ($required) $failed++;
        else $optional++;
    }
    echo ($ok ? 'OK   ' : ($required ? 'FAIL ' : 'WARN ')), $name, PHP_EOL;
}
echo "Mahera - PHP CLI only. Check the website PHP version separately.", PHP_EOL;
result('PHP 8.3+ ('.PHP_VERSION.')', PHP_VERSION_ID >= 80300);
foreach (['PDO','pdo_sqlite','mbstring','fileinfo','session','json','filter'] as $ext) {
    result($ext, extension_loaded($ext));
}
foreach (['ini_set', 'umask', 'session_save_path', 'session_start', 'session_write_close'] as $function) {
    result('Required PHP function '.$function, function_exists($function));
}
result('Private sessions - files handler', ini_get('session.save_handler') === 'files', false);
result('Order notifications after a client disconnect - ignore_user_abort', function_exists('ignore_user_abort'), false);
result('Backup file sync - fsync', function_exists('fsync'), false);
result('Courier history - ctype_digit', function_exists('ctype_digit'), false);
result('Argon2id', defined('PASSWORD_ARGON2ID') && function_exists('password_algos') && in_array('argon2id', password_algos(), true));
try {
    $db = new PDO('sqlite::memory:');
    $db->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
    $v = (string)$db->query('SELECT sqlite_version()')->fetchColumn();
    $db->exec('CREATE TABLE probe (id INTEGER PRIMARY KEY)');
    $ok = (int)$db->query('INSERT INTO probe DEFAULT VALUES RETURNING id')->fetchColumn() === 1;
    result('SQLite 3.35+ ('.$v.') with RETURNING', version_compare($v, '3.35.0', '>=') && $ok);
} catch (Throwable $ex) {
    result('SQLite 3.35+ in memory', false);
}
foreach (['app/api.php','app/seed.json','public/index.php','public/admin-sw.js','app/telegram.php','tools/sync-ads.php'] as $required) {
    result('Readable '.$required, is_readable($root.'/'.$required));
}
foreach (['MAHERA_STORAGE'=>'storage','MAHERA_UPLOADS'=>'public/uploads'] as $env=>$folder) {
    $dir = getenv($env) ?: $root.'/'.$folder;
    result($folder.' exists and is writable', is_dir($dir) && is_writable($dir));
}
result('Outbound HTTP integrations - PHP cURL', function_exists('curl_init') && function_exists('curl_exec'), false);
result('Web Push - cURL multi', function_exists('curl_multi_exec') && function_exists('curl_multi_init'), false);
result('Integrations - OpenSSL AES-256-GCM', function_exists('openssl_get_cipher_methods') && in_array('aes-256-gcm',openssl_get_cipher_methods(),true), false);
result('Web Push - OpenSSL P-256', function_exists('openssl_get_curve_names') && in_array('prime256v1',openssl_get_curve_names(),true), false);
result('Uploads - file_uploads enabled', (bool)ini_get('file_uploads'), false);
if (function_exists('ini_parse_quantity')) {
    $upload = ini_parse_quantity(ini_get('upload_max_filesize'));
    $post = ini_parse_quantity(ini_get('post_max_size'));
    result('Uploads - file limit at least 5 MiB', $upload>=5*1024*1024 || $upload===0, false);
    result('POST limit at least 8 MiB', $post>=8*1024*1024 || $post===0, false);
}
echo "Required failures: $failed. Optional checks to review: $optional.", PHP_EOL;
echo "Also verify HTTPS, web PHP settings, routing, external access, SQLite file locking and backups with your host.", PHP_EOL;
exit($failed ? 1 : 0);

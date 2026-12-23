<?php
declare(strict_types=1);

namespace Mahera;

use PDO;
use Throwable;

// Only these two Bot API operations are supported. Never log the URL (it includes
// the bot secret), a remote description, a customer message or an incoming update.
function telegramHttp(#[\SensitiveParameter] string $token, string $method, #[\SensitiveParameter] array $payload): array
{
    if (!in_array($method,['getUpdates','sendMessage'],true)) return [];
    $curl = curl_init("https://api.telegram.org/bot$token/$method");
    $options = [
        CURLOPT_POST => true, CURLOPT_POSTFIELDS => json_encode($payload, JSON_FLAGS),
        CURLOPT_HTTPHEADER => ['Content-Type: application/json','Accept: application/json'],
        CURLOPT_RETURNTRANSFER => true, CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_CONNECTTIMEOUT => 2, CURLOPT_TIMEOUT => 5,
        CURLOPT_SSL_VERIFYHOST => 2, CURLOPT_SSL_VERIFYPEER => true,
    ];
    if (PHP_OS_FAMILY === 'Windows' && defined('CURLSSLOPT_NATIVE_CA')) {
        $options[CURLOPT_SSL_OPTIONS] = CURLSSLOPT_NATIVE_CA;
    }
    if (!$curl || !curl_setopt_array($curl,$options)) fail(503,'Telegram সংযোগ প্রস্তুত করা যায়নি।');
    $raw = curl_exec($curl);
    return ['http'=>(int)curl_getinfo($curl,CURLINFO_RESPONSE_CODE),
        'body'=>is_string($raw) ? json_decode($raw,true,32) : null];
}

function telegramCall(callable $send, #[\SensitiveParameter] string $token, string $method, #[\SensitiveParameter] array $payload): array
{
    if (!extension_loaded('curl')) fail(503,'Telegram সংযোগের জন্য সার্ভারে PHP cURL চালু করুন।');
    try {
        $response = $send($token,$method,$payload);
    } catch (Throwable) {
        $response = [];
    }
    $body = $response['body'] ?? null;
    if (($response['http'] ?? 0) !== 200 || ($body['ok'] ?? false) !== true || !is_array($body['result'] ?? null)) {
        if ($method === 'getUpdates' && ($response['http'] ?? 0) === 409) {
            fail(502,'বটটি অন্য সেবায় সংযুক্ত। চ্যাট আইডি লিখে আবার চেষ্টা করুন।');
        }
        fail(502,'Telegram সাড়া দেয়নি বা বার্তা গ্রহণ করেনি। বট টোকেন, চ্যাট আইডি ও বটের অনুমতি যাচাই করুন।');
    }
    return $body['result'];
}

function telegramPrivateChat(callable $send, #[\SensitiveParameter] string $token): string
{
    // No offset, webhook changes or allowed_updates changes on someone else's bot.
    $updates = telegramCall($send,$token,'getUpdates',['timeout'=>0,'limit'=>100]);
    $chats = [];
    foreach ($updates as $update) {
        $message = $update['message'] ?? [];
        if (($message['chat']['type'] ?? '') === 'private' && ($message['text'] ?? '') === '/start'
            && ($message['date'] ?? 0) >= time()-600 && isset($message['chat']['id'])) {
            $chats[(string)$message['chat']['id']] = true;
        }
    }
    if (count($chats) !== 1) {
        fail(422,'একটি নির্দিষ্ট চ্যাট খুঁজে পাওয়া যায়নি। বটে /start পাঠান অথবা চ্যাট আইডি লিখুন।');
    }
    return (string)array_key_first($chats);
}

function telegramMessage(callable $send, #[\SensitiveParameter] array $account, #[\SensitiveParameter] string $text): void
{
    $sent = telegramCall($send,$account['token'],'sendMessage',[
        'chat_id'=>$account['chatId'], 'text'=>$text, 'parse_mode'=>'HTML',
        'protect_content'=>true, 'link_preview_options'=>['is_disabled'=>true],
    ]);
    if (!isset($sent['message_id']) || (string)($sent['chat']['id'] ?? '') !== $account['chatId']) {
        fail(502,'Telegram থেকে বার্তা পাঠানোর নিশ্চিত উত্তর পাওয়া যায়নি।');
    }
}

function telegramRow(PDO $db): ?array
{
    if (!orderTableExists($db,'telegram_account')) return null;
    return $db->query('SELECT * FROM telegram_account WHERE id=1')->fetch(PDO::FETCH_ASSOC) ?: null;
}

function telegramSeal(string $storage, #[\SensitiveParameter] array $account): string
{
    $key = credentialKey($storage.'/telegram.key',true);
    $iv = random_bytes(12);
    $cipher = openssl_encrypt(json_encode($account,JSON_FLAGS),'aes-256-gcm',$key,OPENSSL_RAW_DATA,$iv,$tag);
    if ($cipher === false || strlen($tag) !== 16) fail(503,'Telegram সংযোগ সেভ করা যায়নি।');
    return base64_encode($iv.$tag.$cipher);
}

function telegramOpen(string $storage, string $sealed): array
{
    $key = credentialKey($storage.'/telegram.key',false);
    $data = base64_decode($sealed,true);
    $plain = $data !== false && strlen($data)>28 ? openssl_decrypt(substr($data,28),'aes-256-gcm',
        $key,OPENSSL_RAW_DATA,substr($data,0,12),substr($data,12,16)) : false;
    if ($plain === false) fail(503,'Telegram সংযোগ পড়া যায়নি। সার্ভারের কী পরীক্ষা করুন।');
    return json_decode($plain,true,4,JSON_THROW_ON_ERROR);
}

function telegramSettings(PDO $db, string $storage, #[\SensitiveParameter] ?array $body, callable $send): array
{
    if (!metaPixelSecure()) fail(403,'Telegram সেটিংসের জন্য HTTPS ব্যবহার করুন।');
    $row = telegramRow($db);
    $action = $body['action'] ?? '';
    if ($_GET || ($body !== null && (!is_string($action) || !in_array($action,
        ['prepare','verify','test','enable','disable','disconnect','cancel'],true)
        || count($body) !== match ($action) { 'prepare'=>3, 'verify'=>2, default=>1 }))) {
        fail(422,'Telegram সেটিংস যাচাই করুন।');
    }
    if ($action === 'prepare') {
        if ($row) fail(409,'নতুন বট যুক্ত করার আগে আগের সংযোগ মুছুন।');
        $token = $body['token'] ?? null;
        $chatId = $body['chatId'] ?? null;
        if (!is_string($token) || !preg_match('/^[1-9][0-9]{4,15}:[A-Za-z0-9_-]{30,100}$/D',$token)
            || !is_string($chatId) || ($chatId !== '' && !preg_match('/^-?[1-9][0-9]{0,15}$/D',$chatId))) {
            fail(422,'সঠিক বট টোকেন ও সংখ্যায় চ্যাট আইডি দিন।');
        }
        throttle($db,'telegram',8,60);
        unset($_SESSION['telegramPending']);
        if ($chatId === '') $chatId = telegramPrivateChat($send,$token);
        $account = compact('token','chatId');
        $sealed = telegramSeal($storage,$account);
        $code = (string)random_int(100000,999999);
        telegramMessage($send,$account,"🔐 <b>Mahera</b>\nচ্যাট যাচাই কোড <code>$code</code>\n১০ মিনিটের মধ্যে নিজের ড্যাশবোর্ডে কোডটি দিন। কাউকে পাঠাবেন না।");
        $_SESSION['telegramPending'] = ['sealed'=>$sealed,'expires'=>time()+600,'tries'=>5,'code'=>hash('sha256',$code)];
        return ['pending'=>true];
    }
    if ($action === 'verify') {
        $pending = $_SESSION['telegramPending'] ?? null;
        if ($row || !$pending || $pending['expires']<=time() || $pending['tries']<=0) {
            unset($_SESSION['telegramPending']);
            fail(409,'যাচাইয়ের সময় শেষ হয়েছে বা সংযোগ বদলেছে। আবার শুরু করুন।');
        }
        $_SESSION['telegramPending']['tries']--;
        $code = $body['code'] ?? '';
        if (!is_string($code) || !hash_equals($pending['code'],hash('sha256',digits($code)))) {
            if (!$_SESSION['telegramPending']['tries']) {
                unset($_SESSION['telegramPending']);
                fail(409,'পাঁচবার চেষ্টা শেষ। আবার কোড পাঠান।');
            }
            fail(422,'যাচাই কোড মেলেনি। Telegram থেকে সর্বশেষ কোডটি দিন।');
        }
        $account = telegramOpen($storage,$pending['sealed']);
        writeTransaction($db, function () use ($db,$pending,$account) {
            $db->exec('CREATE TABLE IF NOT EXISTS telegram_account (
                id INTEGER PRIMARY KEY CHECK (id=1), credentials TEXT NOT NULL, chat TEXT NOT NULL,
                enabled INTEGER NOT NULL, last TEXT, lastAt TEXT
            )');
            if (telegramRow($db)) fail(409,'ইতিমধ্যে একটি চ্যাট যুক্ত আছে। পেজ রিলোড করুন।');
            $db->prepare('INSERT INTO telegram_account(id,credentials,chat,enabled) VALUES(1,?,?,1)')
                ->execute([$pending['sealed'],'••••'.substr($account['chatId'],-4)]);
        });
        unset($_SESSION['telegramPending']);
    } elseif ($action === 'cancel') {
        unset($_SESSION['telegramPending']);
    } elseif ($action === 'disconnect') {
        unset($_SESSION['telegramPending']);
        if ($row) $db->prepare('DELETE FROM telegram_account WHERE credentials=?')->execute([$row['credentials']]);
    } elseif ($body !== null) {
        if (!$row) fail(409,'আগে Telegram চ্যাট যাচাই করুন।');
        if ($action === 'test') {
            throttle($db,'telegram',8,60);
            telegramMessage($send,telegramOpen($storage,$row['credentials']),
                "🔔 <b>Mahera</b>\nএটি একটি পরীক্ষামূলক বার্তা। আপনার Telegram সংযোগ কাজ করছে।");
        } else {
            if ($action === 'enable') telegramOpen($storage,$row['credentials']);
            $db->prepare('UPDATE telegram_account SET enabled=? WHERE credentials=?')
                ->execute([(int)($action==='enable'),$row['credentials']]);
        }
    }
    if ($body !== null) $row = telegramRow($db);
    return ['configured'=>$row!==null,'enabled'=>(bool)($row['enabled'] ?? false),
        'chat'=>$row['chat'] ?? '','last'=>$row['last'] ?? null,'lastAt'=>$row['lastAt'] ?? null];
}

// One physical line per field. Keep user text out of Telegram's HTML markup.
function telegramField(string $value, int $max=500): string
{
    $value = trim(preg_replace('/[\s\p{Cc}\x{202A}-\x{202E}\x{2066}-\x{2069}]+/u',' ',$value));
    if (mb_strlen($value)>$max) $value = mb_substr($value,0,$max-1).'…';
    return htmlspecialchars($value,ENT_NOQUOTES|ENT_SUBSTITUTE,'UTF-8');
}

function telegramOrderText(PDO $db, string $id): string
{
    $query = $db->prepare('SELECT rowid AS number, name, phone, address, product, variant, size, quantity, total
        FROM orders WHERE id=?');
    $query->execute([$id]);
    $order = $query->fetch(PDO::FETCH_ASSOC);
    $query->closeCursor();
    if (!$order) fail(404,'অর্ডারটি পাওয়া যায়নি।');
    $items = manualDetails($db,$id)['items'] ?? [$order];
    $lines = [
        sprintf('🔔 <b>নতুন অর্ডার এসেছে! (#%02d)</b>',$order['number']),
        '👤 নাম: '.telegramField($order['name']),
        '📞 ফোন: <code>'.telegramField($order['phone']).'</code>',
    ];
    // Even 30 manual items must fit a single sendMessage. Reserve space for the
    // address and receipt, counting UTF-16 units after HTML entity parsing.
    $remaining = 2600;
    foreach ($items as $i=>$item) {
        $product = telegramField($item['product'],200).' - '.telegramField($item['variant'],180);
        $size = $item['size'] === '' ? '—' : telegramField($item['size'],60);
        $pair = "📦 প্রোডাক্ট: $product\n📐 সাইজ ও পরিমাণ: $size × ".$item['quantity'];
        $remaining -= strlen(mb_convert_encoding(htmlspecialchars_decode($pair,ENT_NOQUOTES)."\n",'UTF-16LE','UTF-8'))/2;
        if ($remaining<0) {
            $lines[] = 'আরও '.(count($items)-$i).'টি পণ্যের বিবরণ ড্যাশবোর্ডে দেখুন।';
            break;
        }
        $lines[] = $pair;
    }
    $lines[] = '💰 মোট বিল: ৳'.number_format((int)$order['total'],2,'.','');
    $lines[] = '📍 ঠিকানা: '.telegramField($order['address']);
    $lines[] = 'অর্ডার আইডি: <code>'.telegramField($id).'</code>';
    return implode("\n",$lines);
}

// Called exclusively on the first successful commit. No resends on checkout
// replay, and never hold a SQLite write transaction across the network.
function notifyTelegramOrder(PDO $db, string $storage, string $id, callable $send): void
{
    try {
        $row = telegramRow($db);
        if (empty($row['enabled'])) return;
        $status = 'failed';
        try {
            $account = telegramOpen($storage,$row['credentials']);
            telegramMessage($send,$account,telegramOrderText($db,$id));
            $status = 'sent';
        } catch (Throwable) {
            error_log('Mahera Telegram delivery unavailable');
        }
        $db->prepare('UPDATE telegram_account SET last=?,lastAt=? WHERE credentials=?')
            ->execute([$status,gmdate('c'),$row['credentials']]);
    } catch (Throwable) {
        error_log('Mahera Telegram status unavailable');
    }
}

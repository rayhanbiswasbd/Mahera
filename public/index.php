<?php
declare(strict_types=1);

ini_set('display_errors', '0');
header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: DENY');
header('Referrer-Policy: strict-origin-when-cross-origin');
$policy = "Content-Security-Policy: default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";
header($policy);
header('Cache-Control: no-store');
$path = explode('?', $_SERVER['REQUEST_URI'], 2)[0];
if (str_starts_with($path, '/api/')) {
    header('X-Robots-Tag: noindex, nofollow');
    require dirname(__DIR__).'/app/api.php';
    exit;
}
if (!in_array($_SERVER['REQUEST_METHOD'], ['GET','HEAD'], true)) {
    http_response_code(405);
    header('Allow: GET, HEAD');
    exit;
}
function missing(): never
{
    http_response_code(404);
    header('Content-Type: text/html; charset=utf-8');
    echo '<!doctype html><html lang="bn"><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>৪০৪</title><body style="text-align:center;padding:12vh 1em"><h1>পেজটি পাওয়া যায়নি</h1><a href="/">হোমপেজে ফিরে যান</a></body></html>';
    exit;
}

// Serve a fixed set of file types on the local server and on Apache.
if (preg_match('~^/(?:assets/[A-Za-z0-9-]+\.(?:jpg|woff2|svg|txt)|uploads/[a-f0-9]{32}\.(?:jpg|webp|png)|assets/owner-wall\.webp|assets/admin-(?:192|512)\.png|admin\.webmanifest|admin-sw\.js|(?:admin|owner-login|store|detail|manual|business|insights|alerts|install|stickers|coupons|tracking|returns|fraud|facebook-ads|ads-connect|ads-callback|meta-pixel|campaigns|partial|return-analytics|stock-control|utm|product-profit|backups|advance|customer-tools|reconciliation|push|csv|packing|restock|invoice|order-tools|order-watch|selected-summary|courier-actions|client-filter|shop-analysis|inventory|spending)\.(?:js|css)|fonts\.css)$~D', $path)) {
    $file = str_starts_with($path, '/uploads/')
        ? (getenv('MAHERA_UPLOADS') ?: __DIR__.'/uploads').'/'.basename($path)
        : __DIR__.$path;
    if (!is_file($file)) {
        missing();
    }
    $mime = ['jpg'=>'image/jpeg', 'png'=>'image/png', 'webp'=>'image/webp', 'woff2'=>'font/woff2',
        'svg'=>'image/svg+xml', 'txt'=>'text/plain', 'css'=>'text/css', 'js'=>'text/javascript',
        'webmanifest'=>'application/manifest+json'];
    header('Content-Type: '.$mime[pathinfo($file, PATHINFO_EXTENSION)]);
    header('Cache-Control: '.(str_contains($path, 'uploads/') || str_contains($path, 'assets/')
        ? 'public, max-age=86400' : 'no-cache'));
    header('Content-Length: '.filesize($file));
    readfile($file);
    exit;
}

// Each admin page loads the same private app shell. The API enforces sign-in.
$adminPages = ['new-order','web-orders','orders','all-orders','products','steadfast','fraud-check','facebook-ads','meta-pixel',
    'campaigns','utm','product-profit','backups','partial','return-analytics',
    'stock','purchases','expenses','profit','payments','sales','customers','notifications','coupons','returns',
    'home','product-page','slides','contact','checkout','site','password'];
if (in_array($path, ['/admin', '/admin/', '/admin.html'], true)
    || (preg_match('~^/admin/([a-z-]+)/?$~D', $path, $match) && in_array($match[1], $adminPages, true))) {
    header('Content-Type: text/html; charset=utf-8');
    header('X-Robots-Tag: noindex, nofollow');
    header('Referrer-Policy: no-referrer');
    readfile(__DIR__.'/admin.html');
    exit;
}
$homeAlias = in_array($path, ['/index.html', '/index.php'], true);
if ($homeAlias) {
    $path = '/';
}
$tracking = in_array($path, ['/order/track','/order/track/'], true);
$discovery = in_array($path, ['/robots.txt', '/sitemap.xml'], true);
if (!$tracking && !$discovery && !preg_match('~^/(?:[a-z0-9-]{1,100}/?)?$~D', $path)) {
    missing();
}
define('MAHERA_RENDER', true);
require dirname(__DIR__).'/app/api.php';
header('Content-Type: text/html; charset=utf-8');
try {
    $storage = Mahera\directory(getenv('MAHERA_STORAGE') ?: dirname(__DIR__).'/storage');
    $db = Mahera\database($storage);
    $data = Mahera\siteData($db, true);
    require dirname(__DIR__).'/app/seo.php';
    if ($discovery) {
        Mahera\discovery($path, $data['site']);
    }
    // Refresh the first branded catalog without changing stored paths or customer uploads.
    $photoUrl = static fn(string $src): string => preg_match('~^/assets/(?!review-)[a-z]+-[0-9]+\.jpg$~D', $src)
        ? $src.'?v=mahera-1' : $src;
    $site = &$data['site'];
    // Only the rendered default uses the emblem view. The CMS keeps the original asset path.
    if ($site['logo'] === '/assets/logo.svg') {
        $site['logo'] .= '?v=2#mark';
    }
    if ($tracking) {
        Mahera\trackingPage($site);
        exit;
    }
    if ($site['showHero']) {
        $site['hero']['image'] = $photoUrl($site['hero']['image']);
        $site['hero']['avatars'] = array_map($photoUrl, $site['hero']['avatars']);
    }
    foreach ($site['products'] as &$item) {
        $item['cover'] = $photoUrl($item['cover']);
        $item['images'] = array_map($photoUrl, $item['images']);
    }
    unset($item);
    $slug = trim($path, '/');
    $product = array_column($site['products'], null, 'slug')[$slug] ?? null;
    if ($slug !== '' && !$product) {
        missing();
    }
    // PHP serves bare product slugs. Only redirect verified public products and home aliases.
    $canonicalPath = Mahera\publicPath($slug);
    if ($homeAlias || $path !== $canonicalPath) {
        $query = $_SERVER['QUERY_STRING'] ?? '';
        header('Location: '.$canonicalPath.($query === '' ? '' : '?'.$query), true, 301);
        exit;
    }
    if ($site['showOrder']) {
        $limits = Mahera\storeStock($db,$product ? [$product] : $site['products']);
        if ($limits) $data['stockLimits'] = $limits;
        if ($product && isset($limits[$slug])) $product['limits'] = $limits[$slug];
    }
    try {
        $pixel = Mahera\metaPixelPublic($db);
        if ($pixel) {
            $data['metaPurchase'] = $pixel;
            header($policy."; script-src 'self' https://connect.facebook.net; img-src 'self' https://www.facebook.com"
                ."; connect-src 'self' https://www.facebook.com https://connect.facebook.net");
        }
    } catch (Throwable) {
        error_log('Mahera pixel settings unavailable');
    }
    $base = 'https://'.$site['domain'];
    $tokens = [
        'title' => $product ? $product['name'].' | '.$site['brand'] : ($site['metaTitle'] ?: $site['brand']),
        'description' => ($product['description'] ?? '') ?: $site['metaDescription'],
        'type' => $product ? 'product' : 'website',
        'url' => $base.$canonicalPath,
        'image' => $base.($product['cover'] ?? $site['hero']['image'] ?? $site['products'][0]['cover'] ?? $site['logo']),
        'logo' => $site['logo'],
        'brand' => $site['brand'],
        'tagline' => $site['tagline'],
        'color' => $site['accent'],
        'footer' => $site['footerColor'],
    ];
    $escaped = [];
    foreach ($tokens as $key => $value) {
        $escaped['{{'.$key.'}}'] = htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
    }
    $escaped['{{schema}}'] = Mahera\searchMetadata($site, $product, $tokens);
    $escaped['{{catalog}}'] = Mahera\catalogSummary($site, $product, $tokens);
    $escaped['{{store}}'] = json_encode($data + ['slug'=>$slug],
        JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
    echo strtr(file_get_contents(__DIR__.'/index.html'), $escaped);
} catch (Throwable $e) {
    http_response_code(503);
    error_log('Mahera store unavailable: '.get_class($e).' at '.basename($e->getFile()).':'.$e->getLine());
    echo '<meta charset="utf-8">দোকানটি সাময়িকভাবে বন্ধ। একটু পর আবার চেষ্টা করুন।';
}

<?php
declare(strict_types=1);

namespace Mahera;

require dirname(__DIR__).'/tools/static-seo.php';

function verify(bool $ok, string $label): void
{
    if (!$ok) {
        throw new \RuntimeException($label);
    }
}

$site = json_decode(file_get_contents(dirname(__DIR__).'/app/seed.json'), true, 32, JSON_THROW_ON_ERROR);
$site['domain'] = 'store.example.org';
$site['products'] = array_slice($site['products'], 0, 2);
$site['products'][0]['name'] = 'শীতের সেট <b> & "blue"';
$site['products'][0]['description'] = 'কাপড় & নকশা </script>';
$site['products'][0]['slug'] = 'winter-set';
$base = 'https://store.example.org/';
$root = sys_get_temp_dir().'/mahera-seo-'.bin2hex(random_bytes(8));
mkdir($root);
try {
    $src = $root.'/input';
    mkdir($src);
    $catalog = [''=>null];
    foreach ($site['products'] as $item) {
        $catalog[$item['slug']] = $item;
    }
    foreach ($catalog as $slug=>$item) {
        $data = json_encode(['site'=>$site, 'slug'=>$slug, 'revision'=>10], JSON_HEX_TAG | JSON_THROW_ON_ERROR);
        $folder = $slug ? $src.'/'.$slug : $src;
        if ($slug) {
            mkdir($folder);
        }
        $template = '<html><head>
  <meta property="og:url" content="https://old.example">
  <link rel="canonical" href="https://old.example">
  <script id="store" type="application/json">'.$data.'</script>
</head><body><noscript>Enable scripts</noscript></body></html>';
        file_put_contents($folder.'/index.html', $template);
    }
    foreach (['404.html','_headers','detail.js','detail.css','store.css','fonts.css','private.php','.env'] as $file) {
        file_put_contents($src.'/'.$file, 'fixture');
    }
    $js = 'href="/${p.slug}" href="/${esc(item.slug)}#order" href="#order"';
    file_put_contents($src.'/store.js', $js);
    $out = $root.'/output';
    buildStaticSite($src, $out);
    verify(!file_exists($out.'/private.php') && !file_exists($out.'/.env'), 'Public files only');
    verify(file_get_contents($out.'/store.js') === 'href="/${p.slug}/" href="/${esc(item.slug)}/#order" href="#order"', 'Directory links');
    verify(str_contains(file_get_contents($out.'/robots.txt'), 'Sitemap: '.$base.'sitemap.xml'), 'Robots');
    $urls = simplexml_load_file($out.'/sitemap.xml');
    verify($urls !== false && count($urls->url) === count($catalog), 'Sitemap syntax and count');
    $i = 0;
    foreach ($catalog as $slug=>$product) {
        $path = publicPath($slug, true).'index.html';
        $url = $base.($slug ? $slug.'/' : '');
        $html = file_get_contents($out.$path);
        verify(staticStore($html) === staticStore(file_get_contents($src.$path)), 'Store snapshot unchanged');
        verify((string)$urls->url[$i++]->loc === $url, 'Sitemap URL');
        verify(substr_count($html, 'rel="canonical"') === 1 && str_contains($html, 'rel="canonical" href="'.$url.'"'), 'Canonical');
        verify(substr_count($html, 'property="og:url"') === 1 && str_contains($html, 'property="og:url" content="'.$url.'"'), 'OG URL');
        verify(preg_match('~<script type="application/ld\+json">(.*?)</script>~s', $html, $match) === 1, 'JSON-LD');
        $graph = json_decode($match[1], true, 32, JSON_THROW_ON_ERROR)['@graph'];
        verify($graph[1]['url'] === $url && $graph[0]['@type'] === 'OnlineStore', 'Page URL and shop');
        if ($product) {
            verify($graph[1]['@type']==='Product' && $graph[1]['name']===$product['name'], 'Product');
            verify(array_column($graph[1]['offers'], 'price') === array_column($product['variants'],'price'), 'Visible prices');
            verify($graph[2]['itemListElement'][1]['item'] === $url, 'Breadcrumbs');
        } else {
            verify($graph[1]['@type']==='WebSite' && str_contains($html, 'href="/winter-set/"'), 'Home links');
        }
    }
    verify(str_contains(file_get_contents($out.'/_redirects'), '/winter-set /winter-set/ 301'), 'Permanent redirects');
    buildStaticSite($out, $root.'/rebuilt');
    foreach (['index.html','store.js','winter-set/index.html','sitemap.xml','_redirects'] as $file) {
        verify(file_get_contents($root.'/rebuilt/'.$file) === file_get_contents($out.'/'.$file), 'Idempotent '.$file);
    }
    $site['showOrder'] = false;
    $schema = searchMetadata($site, $site['products'][0], ['url'=>$base.'winter-set/','description'=>'','image'=>$base.'cover.jpg']);
    verify(!str_contains($schema, '"offers"'), 'No offers with checkout closed');
    $bad = str_replace('"active":true', '"active":false', file_get_contents($src.'/index.html'));
    file_put_contents($src.'/index.html', $bad);
    try {
        buildStaticSite($src, $root.'/invalid');
        throw new \LogicException('Hidden products must not be published');
    } catch (\RuntimeException $exception) {
        verify(!is_dir($root.'/invalid'), 'Invalid catalog must stop before publishing');
    }
    echo "PASS SEO, public pages, prices, redirects, escaped markup, repeat export and private files.\n";
} finally {
    $it = new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator($root, \FilesystemIterator::SKIP_DOTS),
        \RecursiveIteratorIterator::CHILD_FIRST);
    foreach ($it as $file) {
        $file->isDir() ? rmdir($file->getPathname()) : unlink($file->getPathname());
    }
    rmdir($root);
}

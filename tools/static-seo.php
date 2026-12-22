<?php
declare(strict_types=1);

namespace Mahera;

require_once dirname(__DIR__).'/app/seo.php';

// Upgrade an existing public WhatsApp export, never the admin tree or a database.
function staticStore(string $html): array
{
    if (!preg_match('~<script id="store" type="application/json">(.*?)</script>~s', $html, $match)) {
        throw new \RuntimeException('Missing exported store data.');
    }
    return json_decode($match[1], true, 32, JSON_THROW_ON_ERROR);
}

function staticProductLinks(string $js): string
{
    // Keep fragment-only links such as #order on the current product.
    foreach (['p.slug','esc(p.slug)','esc(item.slug)','esc(featured.slug)'] as $expression) {
        $prefix = 'href="/${'.$expression.'}';
        $js = str_replace([$prefix.'"', $prefix.'#'], [$prefix.'/"', $prefix.'/#'], $js);
    }
    return str_replace("link.href = '/' + primary.slug;", "link.href = '/' + primary.slug + '/';", $js);
}

function staticPage(string $html, array $site, ?array $product): string
{
    $base = 'https://'.$site['domain'];
    $tokens = [
        'url'=>$base.publicPath($product['slug'] ?? '', true),
        'description'=>($product['description'] ?? '') ?: $site['metaDescription'],
        'image'=>$base.($product['cover'] ?? $site['hero']['image'] ?? $site['products'][0]['cover'] ?? $site['logo']),
    ];
    $escape = static fn(string $s) => htmlspecialchars($s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
    // Only replace the metadata owned by this exporter. Preserve the original #store JSON verbatim.
    $html = preg_replace('~^  <!-- mahera-seo -->.*?<!-- /mahera-seo -->\R~ms', '', $html);
    $html = preg_replace('~^  <(?:meta property="og:url"|link rel="canonical") [^>]*>\R~m', '', $html);
    if (str_contains($html, 'application/ld+json') || str_contains($html, 'rel="canonical"')
        || substr_count($html, '</head>') !== 1) {
        throw new \RuntimeException('Unexpected existing metadata. Check the static template.');
    }
    $url = $escape($tokens['url']);
    $tags = [
        '<!-- mahera-seo -->',
        '<link rel="canonical" href="'.$url.'">',
        '<meta property="og:url" content="'.$url.'">',
        '<meta property="og:type" content="'.($product ? 'product' : 'website').'">',
        '<meta property="og:locale" content="bn_BD">',
        '<meta property="og:site_name" content="'.$escape($site['brand']).'">',
        '<meta name="author" content="rayhanbiswas">',
        '<link rel="author" href="https://github.com/rayhanbiswasbd">',
        '<meta name="twitter:card" content="summary_large_image">',
        '<script type="application/ld+json">'.searchMetadata($site, $product, $tokens).'</script>',
        '<!-- /mahera-seo -->',
    ];
    $html = str_replace('</head>', '  '.implode("\n  ", $tags)."\n</head>", $html);
    $summary = catalogSummary($site, $product, $tokens, true);
    $html = preg_replace_callback('~<noscript>.*?</noscript>~s', static fn() =>
        '<noscript>'.$summary.'অর্ডার করতে ব্রাউজারে JavaScript চালু করুন।</noscript>', $html, 1, $count);
    if ($count !== 1) {
        throw new \RuntimeException('Expected the storefront fallback.');
    }
    return $html;
}

function buildStaticSite(string $source, string $target): void
{
    $src = realpath($source);
    if (!$src || !is_file($src.'/index.html') || is_file($src.'/index.php') || file_exists($target)
        || !is_dir(dirname($target))) {
        throw new \RuntimeException('Use a static storefront and a new output folder.');
    }
    $read = static function (string $path) use ($src): string {
        $file = realpath($src.'/'.$path);
        if (!$file || !str_starts_with($file, $src.DIRECTORY_SEPARATOR) || !is_file($file)) {
            throw new \RuntimeException('Missing or invalid public file: '.$path);
        }
        $content = file_get_contents($file);
        if ($content === false) {
            throw new \RuntimeException('Cannot read '.$path);
        }
        return $content;
    };
    $home = $read('index.html');
    $data = staticStore($home);
    $site = $data['site'];
    if (!filter_var($site['domain'], FILTER_VALIDATE_DOMAIN, FILTER_FLAG_HOSTNAME)
        || !str_contains($site['domain'], '.') || ($data['slug'] ?? '') !== '') {
        throw new \RuntimeException('Invalid public domain or home page.');
    }
    $pages = ['index.html'=>staticPage($home, $site, null)];
    $redirects = [];
    foreach ($site['products'] as $product) {
        $slug = $product['slug'];
        if (!preg_match('/^[a-z0-9]+(?:-[a-z0-9]+)*$/D', $slug) || !$product['active']
            || in_array($slug, ['api','admin','assets','uploads','storage','index'], true)
            || isset($pages[$slug.'/index.html'])) {
            throw new \RuntimeException('Export must contain only unique published products.');
        }
        $file = $slug.'/index.html';
        $html = $read($file);
        $page = staticStore($html);
        if ($page['site'] !== $site || $page['slug'] !== $slug || $page['revision'] !== $data['revision']) {
            throw new \RuntimeException('Mismatched catalog on '.$file);
        }
        $pages[$file] = staticPage($html, $site, $product);
        $redirects[] = '/'.$slug.' /'.$slug.'/ 301';
    }
    $rules = implode("\n", $redirects)."\n";
    if (file_exists($src.'/_redirects') && trim($read('_redirects')) !== trim($rules)) {
        throw new \RuntimeException('Custom redirects found. Review before rebuilding.');
    }
    $pages['_redirects'] = $rules;
    $pages['robots.txt'] = robotsText($site);
    $pages['sitemap.xml'] = catalogSitemap($site, true);
    $pages['store.js'] = staticProductLinks($read('store.js'));
    foreach (['404.html','_headers','detail.js','detail.css','store.css','fonts.css'] as $file) {
        $pages[$file] = $read($file);
    }
    // Copy only static media. Never include configuration, server code or private backups.
    $assets = [];
    foreach (['assets','uploads'] as $dir) {
        if (!is_dir($src.'/'.$dir)) {
            continue;
        }
        foreach (scandir($src.'/'.$dir) as $file) {
            $pattern = $dir === 'assets' ? '/^[a-z0-9-]+\.(?:jpg|png|webp|svg|woff2|txt)$/iD'
                : '/^[a-f0-9]{32}\.(?:jpg|png|webp)$/D';
            if (preg_match($pattern, $file)) {
                $assets[] = $dir.'/'.$file;
            }
        }
    }
    if (!mkdir($target)) {
        throw new \RuntimeException('Cannot create output directory.');
    }
    $write = static function (string $path, string $content) use ($target): void {
        $file = $target.'/'.$path;
        if ((!is_dir(dirname($file)) && !mkdir(dirname($file))) || file_put_contents($file, $content) !== strlen($content)) {
            throw new \RuntimeException('Cannot write '.$path);
        }
    };
    foreach ($pages as $path=>$content) {
        $write($path, $content);
    }
    foreach ($assets as $file) {
        $write($file, $read($file));
    }
}

if (PHP_SAPI === 'cli' && realpath($_SERVER['SCRIPT_FILENAME']) === __FILE__) {
    if ($argc !== 3) {
        fwrite(STDERR, "Usage: php tools/static-seo.php SOURCE NEW_OUTPUT\n");
        exit(2);
    }
    buildStaticSite($argv[1], $argv[2]);
    echo "Built static storefront in ".$argv[2]."\n";
}

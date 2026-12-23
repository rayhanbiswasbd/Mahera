<?php
declare(strict_types=1);

namespace Mahera;

// Only the public, filtered catalog may be used for discovery.
function publicPath(string $slug, bool $directory = false): string
{
    return '/'.$slug.($directory && $slug !== '' ? '/' : '');
}

function robotsText(array $site): string
{
    return "User-agent: *\nDisallow: /api/\n\nSitemap: https://".$site['domain']."/sitemap.xml\n";
}

function catalogSitemap(array $site, bool $directory = false): string
{
    $base = 'https://'.$site['domain'];
    $xml = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n";
    $xml .= "<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">\n";
    foreach (['', ...array_column($site['products'], 'slug')] as $slug) {
        $url = htmlspecialchars($base.publicPath($slug, $directory), ENT_XML1 | ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
        $xml .= "  <url><loc>".$url."</loc></url>\n";
    }
    return $xml."</urlset>\n";
}

function discovery(string $path, array $site): never
{
    $robots = $path === '/robots.txt';
    header('Content-Type: '.($robots ? 'text/plain' : 'application/xml').'; charset=utf-8');
    echo $robots ? robotsText($site) : catalogSitemap($site);
    exit;
}

function searchMetadata(array $site, ?array $product, array $tokens): string
{
    $base = 'https://'.$site['domain'];
    $shop = [
        '@type'=>'OnlineStore', '@id'=>$base.'/#shop', 'name'=>$site['brand'],
        'url'=>$base.'/', 'logo'=>$base.$site['logo'],
    ];
    if ($product) {
        $page = [
            '@type'=>'Product', '@id'=>$tokens['url'].'#product', 'url'=>$tokens['url'], 'name'=>$product['name'],
            'description'=>$tokens['description'], 'image'=>$tokens['image'],
            'brand'=>['@type'=>'Brand','name'=>$site['brand']],
        ];
        if ($site['showOrder']) {
            foreach ($product['variants'] as $i=>$variant) {
                $values = $product['limits'][$i] ?? [];
                $availability = $values && !in_array(null,$values,true)
                    ? ['availability'=>'https://schema.org/'.(max($values)>0 ? 'InStock':'OutOfStock')] : [];
                $page['offers'][] = $availability + [
                    '@type'=>'Offer', 'name'=>$variant['name'], 'url'=>$tokens['url'],
                    'priceCurrency'=>'BDT', 'price'=>$variant['price'], 'seller'=>['@id'=>$shop['@id']],
                ];
            }
        }
    } else {
        $page = [
            '@type'=>'WebSite', '@id'=>$base.'/#website', 'url'=>$base.'/', 'name'=>$site['brand'], 'inLanguage'=>'bn-BD',
            'description'=>$tokens['description'], 'publisher'=>['@id'=>$shop['@id']],
            'creator'=>['@type'=>'Person', 'name'=>'rayhanbiswas', 'alternateName'=>'rayhanbiswasbd',
                'url'=>'https://github.com/rayhanbiswasbd'],
        ];
    }
    $graph = [$shop, $page];
    if ($product) {
        $graph[] = [
            '@type'=>'BreadcrumbList', '@id'=>$tokens['url'].'#breadcrumb',
            'itemListElement'=>[
                ['@type'=>'ListItem','position'=>1,'name'=>$site['brand'],'item'=>$base.'/'],
                ['@type'=>'ListItem','position'=>2,'name'=>$product['name'],'item'=>$tokens['url']],
            ],
        ];
    }
    return json_encode(['@context'=>'https://schema.org','@graph'=>$graph],
        JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_UNESCAPED_UNICODE
        | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
}

// Give visitors without JavaScript native links and the actual package prices.
// store.js replaces the main element's contents once the interactive UI is ready.
function catalogSummary(array $site, ?array $product, array $tokens, bool $directory = false): string
{
    $html = static fn(string $value): string => htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
    $title = $html($product['name'] ?? $site['brand']);
    $content = '<h1>'.$title.'</h1><p>'.$html($tokens['description']).'</p><ul>';
    if ($product) {
        foreach ($product['variants'] as $variant) {
            $content .= '<li>'.$html($variant['name']).' · ৳'.number_format($variant['price']).'</li>';
        }
    } else {
        foreach ($site['products'] as $item) {
            $content .= '<li><a href="'.$html(publicPath($item['slug'], $directory)).'">'.$html($item['name']).'</a></li>';
        }
    }
    return $content.'</ul>';
}

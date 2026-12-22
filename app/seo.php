<?php
declare(strict_types=1);

namespace Mahera;

// Only the public, filtered catalog may be used for discovery.
function discovery(string $path, array $site): never
{
    $base = 'https://'.$site['domain'];
    if ($path === '/robots.txt') {
        header('Content-Type: text/plain; charset=utf-8');
        echo "User-agent: *\nDisallow: /api/\n\nSitemap: ".$base."/sitemap.xml\n";
        exit;
    }

    header('Content-Type: application/xml; charset=utf-8');
    echo "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n";
    echo "<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">\n";
    foreach (['', ...array_column($site['products'], 'slug')] as $slug) {
        $url = htmlspecialchars($base.'/'.$slug, ENT_XML1 | ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
        echo "  <url><loc>".$url."</loc></url>\n";
    }
    echo "</urlset>\n";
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
            '@type'=>'Product', 'url'=>$tokens['url'], 'name'=>$product['name'],
            'description'=>$tokens['description'], 'image'=>$tokens['image'],
            'brand'=>['@type'=>'Brand','name'=>$site['brand']],
        ];
        if ($site['showOrder']) {
            foreach ($product['variants'] as $variant) {
                $page['offers'][] = [
                    '@type'=>'Offer', 'name'=>$variant['name'], 'url'=>$tokens['url'],
                    'priceCurrency'=>'BDT', 'price'=>$variant['price'], 'seller'=>['@id'=>$shop['@id']],
                ];
            }
        }
    } else {
        $page = [
            '@type'=>'WebSite', 'url'=>$base.'/', 'name'=>$site['brand'], 'inLanguage'=>'bn-BD',
            'description'=>$tokens['description'], 'publisher'=>['@id'=>$shop['@id']],
            'creator'=>['@type'=>'Person', 'name'=>'rayhanbiswas', 'alternateName'=>'rayhanbiswasbd',
                'url'=>'https://github.com/rayhanbiswasbd'],
        ];
    }
    return json_encode(['@context'=>'https://schema.org','@graph'=>[$shop,$page]],
        JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_UNESCAPED_UNICODE
        | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
}

// Give visitors without JavaScript native links and the actual package prices.
// store.js replaces the main element's contents once the interactive UI is ready.
function catalogSummary(array $site, ?array $product, array $tokens): string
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
            $content .= '<li><a href="/'.$html($item['slug']).'">'.$html($item['name']).'</a></li>';
        }
    }
    return $content.'</ul>';
}

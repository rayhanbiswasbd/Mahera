<?php
declare(strict_types=1);

// Validate the whole snapshot before publishing it. Reject unknown keys and missing fields.
function validateSite(array $site): void
{
    $seed = json_decode(file_get_contents(__DIR__.'/seed.json'), true, 64, JSON_THROW_ON_ERROR);
    $check = static function (bool $ok, string $message): void {
        if (!$ok) {
            throw new InvalidArgumentException($message);
        }
    };
    $shape = static function (mixed $value, array $model, string $label) use ($check): void {
        $check(is_array($value) && !array_diff_key($model, $value) && !array_diff_key($value, $model),
            "$label এর সব ঘর যাচাই করুন।");
        foreach ($model as $key => $sample) {
            $field = $value[$key];
            $check(gettype($sample) === gettype($field), "$label এর $key সঠিকভাবে লিখুন।");
            if (is_string($sample)) {
                $check(mb_strlen($field) <= 1000 && !str_contains($field, "\0"), "$key সর্বোচ্চ ১০০০ অক্ষর হতে পারে।");
            }
        }
    };
    $required = static function (array $data, string ...$keys) use ($check): void {
        foreach ($keys as $name) {
            $check(trim($data[$name]) !== '', "$name খালি রাখা যাবে না।");
        }
    };
    $list = static function (array $items, int $min, int $max, string $label) use ($check): void {
        $check(array_is_list($items) && count($items) >= $min && count($items) <= $max,
            "$label এর সংখ্যা $min থেকে $max এর মধ্যে রাখুন।");
    };
    $image = static function (mixed $path) use ($check): void {
        $check(is_string($path) && preg_match('~^/(?:assets/(?:[a-z]+-[0-9]+\.jpg|logo\.svg)|uploads/[a-f0-9]{32}\.(?:png|jpg|webp))$~D', $path) === 1,
            'ছবি আপলোড করুন বা তালিকা থেকে বেছে নিন।');
        $file = str_starts_with($path, '/uploads/')
            ? (getenv('MAHERA_UPLOADS') ?: dirname(__DIR__).'/public/uploads').'/'.basename($path)
            : dirname(__DIR__).'/public'.$path;
        $check(is_file($file), 'ছবিটি পাওয়া যায়নি। আবার আপলোড করুন।');
    };

    $shape($site, $seed, 'সাইট');
    foreach (['hero', 'collection', 'contact', 'detail', 'checkout', 'slides'] as $key) {
        $shape($site[$key], $seed[$key], $key);
    }
    $slides = $site['slides'];
    foreach (['topMs', 'largeMs', 'reviewMs'] as $key) {
        $check($slides[$key] >= 1000 && $slides[$key] <= 60000 && $slides[$key] % 100 === 0,
            'স্লাইডের সময় ১ থেকে ৬০ সেকেন্ডের মধ্যে ০.১ সেকেন্ডের ধাপে দিন।');
    }
    $check($slides['fadeMs'] >= 100 && $slides['fadeMs'] <= 2000 && $slides['fadeMs'] % 100 === 0
        && $slides['fadeMs'] < $slides['largeMs'],
        'ফেডের সময় ০.১ থেকে ২ সেকেন্ডের মধ্যে এবং বড় ছবি বদলের ব্যবধানের চেয়ে কম রাখুন।');
    $check($slides['reviewMoveMs'] >= 100 && $slides['reviewMoveMs'] <= 3000 && $slides['reviewMoveMs'] % 50 === 0,
        'রিভিউ সরার সময় ০.১ থেকে ৩ সেকেন্ডের মধ্যে ০.০৫ সেকেন্ডের ধাপে দিন।');
    $check($slides['progressHeight'] >= 1 && $slides['progressHeight'] <= 10,
        'প্রগ্রেস বারের উচ্চতা ১ থেকে ১০ পিক্সেলের মধ্যে রাখুন।');
    $check(preg_match('/^#[a-f0-9]{6}$/iD', $slides['progressColor']) === 1, 'প্রগ্রেস বারের সঠিক রং নির্বাচন করুন।');
    $required($site, 'brand', 'domain', 'headerButton', 'reviewsButton');
    $required($site['hero'], 'primary', 'secondary');
    $required($site['collection'], 'buy');
    $required($site['detail'], 'galleryButton', 'buy');
    $required($site['checkout'], 'confirm');
    $check(filter_var($site['domain'], FILTER_VALIDATE_DOMAIN, FILTER_FLAG_HOSTNAME) !== false
        && str_contains($site['domain'], '.'), 'শুধু ডোমেইন নাম লিখুন, যেমন maherabd.com।');
    $check($site['phone'] === '' || preg_match('/^01[3-9][0-9]{8}$/D', $site['phone']) === 1, '১১ অঙ্কের মোবাইল নম্বর দিন।');
    foreach (['accent','footerColor'] as $key) {
        $check(preg_match('/^#[a-f0-9]{6}$/iD', $site[$key]) === 1, 'সঠিক রং নির্বাচন করুন।');
    }
    foreach (['insideFee', 'outsideFee'] as $key) {
        $check($site[$key] >= 0 && $site[$key] <= 10000, 'ডেলিভারি চার্জ ০ থেকে ১০,০০০ টাকার মধ্যে দিন।');
    }
    $image($site['logo']);
    $image($site['hero']['image']);
    $list($site['hero']['avatars'], 0, 8, 'অ্যাভাটার');
    $list($site['reviews'], 0, 20, 'রিভিউ');
    foreach (array_merge($site['hero']['avatars'], $site['reviews']) as $path) {
        $image($path);
    }
    $list($site['benefits'], 0, 8, 'সুবিধা');
    foreach ($site['benefits'] as $benefit) {
        $shape($benefit, $seed['benefits'][0], 'সুবিধা');
        $check(in_array($benefit['icon'], ['sparkles','check','truck','refresh'], true), 'সুবিধার আইকন নির্বাচন করুন।');
    }
    $list($site['products'], 0, 80, 'পণ্য');
    $used = ['admin', 'api', 'assets', 'uploads', 'index', 'storage'];
    $sample = $seed['products'][0];
    foreach ($site['products'] as $product) {
        $shape($product, $sample, 'পণ্য');
        $required($product, 'name', 'slug');
        $slug = $product['slug'];
        $check(strlen($slug) <= 100 && preg_match('/^[a-z0-9]+(?:-[a-z0-9]+)*$/D', $slug) === 1 && !in_array($slug, $used, true),
            'প্রতিটি পণ্যের জন্য আলাদা লিংক দিন। ইংরেজি ছোট হাতের অক্ষর, সংখ্যা ও হাইফেন ব্যবহার করুন।');
        $used[] = $slug;
        $image($product['cover']);
        $list($product['images'], 1, 20, 'গ্যালারির ছবি');
        foreach ($product['images'] as $path) {
            $image($path);
        }
        $check($product['oldPrice'] >= 0 && $product['oldPrice'] <= 1000000, 'নিয়মিত মূল্য যাচাই করুন।');
        $list($product['variants'], 1, 10, 'প্যাকেজ');
        $hasSize = false;
        foreach ($product['variants'] as $variant) {
            $shape($variant, $sample['variants'][0], 'প্যাকেজ');
            $required($variant, 'name');
            $check($variant['price'] >= 1 && $variant['price'] <= 1000000, 'প্যাকেজের মূল্য ১ থেকে ১০,০০,০০০ টাকার মধ্যে দিন।');
            $hasSize = $hasSize || $variant['needsSize'];
        }
        $list($product['sizes'], (int)$hasSize, 30, 'সাইজ');
        $list($product['features'], 0, 30, 'বৈশিষ্ট্য');
        foreach (array_merge($product['features'], $product['sizes']) as $text) {
            $check(is_string($text) && trim($text) !== '' && mb_strlen($text) <= 1000, 'বৈশিষ্ট্য ও সাইজ যাচাই করুন।');
        }
        $check(count(array_unique($product['sizes'])) === count($product['sizes']), 'একই সাইজ একবার লিখুন।');
    }
}

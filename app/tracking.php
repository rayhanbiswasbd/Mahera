<?php
declare(strict_types=1);

namespace Mahera;

use PDO;

// Public lookup never contacts a courier or serializes the private order record.
function trackOrder(PDO $db, array $body): array
{
    throttle($db, 'track', 20, 300);
    $id = strtoupper(digits(field($body, 'id', 15, 15)));
    $phone = preg_replace('/[\s()-]+/u', '', digits(field($body, 'phone', 11, 24)));
    $phone = preg_replace('/^\+?88(?=01)/', '', $phone);
    if (count($body) !== 2 || !preg_match('/^MH-[A-F0-9]{12}$/D', $id)
        || !preg_match('/^01[3-9][0-9]{8}$/D', $phone)) {
        fail(422, 'অর্ডার নম্বর ও মোবাইল নম্বর যাচাই করুন।');
    }

    $find = $db->prepare('SELECT id, createdAt, status, total FROM orders WHERE id=? AND phone=?');
    $find->execute([$id,$phone]);
    $order = $find->fetch();
    if (!$order) {
        fail(404, 'অর্ডার নম্বর ও মোবাইল নম্বর মেলেনি। আবার যাচাই করুন।');
    }

    $shipment = steadfastInstalled($db) ? steadfastShipment($db,$id) : null;
    $tracking = ($shipment['state'] ?? '') === 'booked' ? $shipment['trackingCode'] : null;
    $case = trackedReturn($db,$id);
    return $order + [
        'trackingCode' => $tracking,
        'afterSales' => $case ? ['type'=>$case['type'], 'status'=>$case['status']] : null,
    ];
}

function trackingPage(array $site): void
{
    header('X-Robots-Tag: noindex, nofollow');
    $esc = static fn(string $value): string => htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
    ?>
<!doctype html>
<html lang="bn" style="--accent:<?= $esc($site['accent']) ?>">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>অর্ডার ট্র্যাকিং | <?= $esc($site['brand']) ?></title>
  <link rel="icon" href="<?= $esc($site['logo']) ?>">
  <link rel="stylesheet" href="/fonts.css">
  <link rel="stylesheet" href="/store.css">
  <link rel="stylesheet" href="/tracking.css">
  <script type="module" src="/tracking.js"></script>
</head>
<body class="storefront tracking">
  <a class="skip-link" href="#main">মূল অংশে যান</a>
  <header class="site-header">
    <div class="wrap header-inner">
      <a class="brand" href="/">
        <img src="<?= $esc($site['logo']) ?>" alt="" width="48" height="48">
        <span><?= $esc($site['brand']) ?><small><?= $esc($site['tagline']) ?></small></span>
      </a>
      <a class="track-home" href="/">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12H4m7-7-7 7 7 7"/></svg>দোকানে ফিরুন
      </a>
    </div>
  </header>
  <main id="main" tabindex="-1">
    <div class="tracking-card">
      <div class="tracking-title">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="m12 2 9 5v10l-9 5-9-5V7l9-5ZM3 7l9 5 9-5m-9 5v10M7.5 4.5l9 5V14"/>
        </svg>
        <h1>অর্ডার ট্র্যাকিং</h1>
      </div>
      <noscript>অর্ডারের অবস্থা দেখতে ব্রাউজারে JavaScript চালু করুন।</noscript>
      <form id="trackingForm" method="post" autocomplete="off">
        <p>অর্ডারের রসিদে থাকা নম্বর ও অর্ডার করার সময় দেওয়া মোবাইল নম্বর লিখুন।</p>
        <label>অর্ডার নম্বর
          <input name="id" placeholder="MH-123456ABCDEF" autocapitalize="characters" spellcheck="false" maxlength="24" required>
        </label>
        <label>মোবাইল নম্বর
          <input type="tel" name="phone" inputmode="tel" placeholder="01XXXXXXXXX" maxlength="24" required>
        </label>
        <p id="trackingError" role="alert" hidden></p>
        <button class="btn" type="submit" disabled>অর্ডারের অবস্থা দেখুন</button>
      </form>
      <section id="trackingResult" aria-labelledby="trackingStatus" hidden>
        <h2 id="trackingStatus" tabindex="-1"></h2>
        <dl>
          <div><dt>অর্ডার নম্বর</dt><dd id="trackingId"></dd></div>
          <div><dt>অর্ডারের তারিখ</dt><dd id="trackingDate"></dd></div>
          <div><dt>অর্ডারের মোট মূল্য</dt><dd id="trackingTotal"></dd></div>
          <div data-parcel hidden><dt>Steadfast ট্র্যাকিং কোড</dt><dd id="trackingCode"></dd></div>
          <div data-service hidden><dt id="serviceType"></dt><dd id="serviceState"></dd></div>
        </dl>
        <p>দোকানের সর্বশেষ সংরক্ষিত তথ্য দেখানো হচ্ছে।</p>
        <button id="trackingReset" type="button" class="btn">অন্য অর্ডার দেখুন</button>
      </section>
    </div>
  </main>
</body>
</html>
    <?php
}

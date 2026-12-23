<?php
declare(strict_types=1);

namespace Mahera;

use PDO;

// Allocate in the smallest unit of the input, rounding cumulative shares so
// the last share receives exactly the remainder. Zero-price orders use units.
function productShares(int $amount, array $weights): array
{
    $total = array_sum($weights);
    $assigned = $cumulative = 0;
    $shares = [];
    foreach ($weights as $key=>$weight) {
        $cumulative += $weight;
        $target = !$total ? 0 : ($cumulative===$total ? $amount : (int)round($amount*$cumulative/$total));
        $shares[$key] = $target - $assigned;
        $assigned = $target;
    }
    return $shares;
}

// Optional collector for the same FIFO issue and recovery events used by the books.
final class ProductCosts
{
    private array $rows = [];

    public function add(array $line, string $field, int $amount, ?string $orderId=null): void
    {
        $key = $line['slug'];
        $this->rows[$key] ??= ['slug'=>$key,'product'=>$line['product']] + array_fill_keys([
            'units','gross','discount','shipping','cost','loss','recovery','exchangeCost',
            'fees','refunds','returnExpenses','missing','partial'
        ],0);
        $this->rows[$key][$field] += $amount;
    }

    private function allocate(array $lines, string $field, int $amount): void
    {
        if (!$amount) return;
        $weights = array_map(static fn($item)=>$item['quantity']*$item['unitPrice'],$lines);
        if (!array_sum($weights)) $weights = array_column($lines,'quantity');
        foreach (productShares($amount,$weights) as $i=>$value) $this->add($lines[$i],$field,$value);
    }

    public function order(array $row, array $cases, int $periodFees, string $from, string $to): void
    {
        $date = $row['eventDay'] ?? $row['placed'];
        $lines = $row['manual']['items'] ?? [$row];
        $delivered = $row['status']==='delivered';
        if ($date >= $from && $date <= $to && $delivered) {
            $gross = 0;
            foreach ($lines as $item) {
                $value = $item['unitPrice']*$item['quantity'];
                $this->add($item,'units',$item['quantity']);
                $this->add($item,'gross',$value);
                $gross += $value;
            }
            // Retain the recorded total, including price overrides and coupon discounts.
            $this->allocate($lines,'discount',$gross+$row['fee']-$row['total']);
            $this->allocate($lines,'shipping',$row['fee']);
        } elseif ($date >= $from && $date <= $to && $row['status']==='partial') {
            foreach ($lines as $item) $this->add($item,'partial',$item['quantity']);
        }
        // Payment dates and adjustments can fall outside the delivery period.
        $this->allocate($lines,'fees',$periodFees);
        foreach ($cases as $case) {
            if ($case['day'] < $from || $case['day'] > $to) continue;
            $items = [];
            foreach ($case['items'] as $item) {
                $items[] = ['quantity'=>$item['quantity']] + $lines[$item['index']];
            }
            if ($delivered) $this->allocate($items,'refunds',$case['refund']);
            $this->allocate($items,'returnExpenses',$case['expense']);
        }
    }

    public function finish(array $books, int $ads, ?int $extra): array
    {
        $weights = [];
        foreach ($this->rows as $slug=>$item) {
            $weights[$slug] = $item['gross']-$item['discount']+$item['shipping'];
        }
        // No positive sales base: show overhead explicitly instead of inventing
        // a product sale. This keeps zero-sale days in the period total.
        if (!array_sum($weights) && ($books['expenses'] || $extra)) {
            $this->add(['slug'=>'','product'=>'ভাগ করা যায়নি'],'units',0);
            $weights[''] = 1;
        }
        $regular = productShares(($books['expenses']-$ads)*100,$weights);
        $booked = productShares($ads*100,$weights);
        $unbooked = productShares($extra ?? 0,$weights);
        $rows = [];
        foreach ($this->rows as $slug=>$item) {
            $revenue = $item['gross']-$item['discount']+$item['shipping'];
            $direct = $item['cost']+$item['loss']+$item['fees']+$item['refunds']
                +$item['returnExpenses']+$item['exchangeCost']-$item['recovery'];
            $profit = ($revenue-$direct)*100-$regular[$slug]-$booked[$slug];
            $rows[] = $item + [
                'revenue'=>$revenue, 'direct'=>$direct, 'expenses'=>$regular[$slug]/100,
                'ads'=>$booked[$slug]/100, 'meta'=>$extra===null ? null : $unbooked[$slug]/100,
                'bookProfit'=>$books['profit']===null ? null : $profit/100,
                'net'=>$books['profit']===null || $extra===null ? null : ($profit-$unbooked[$slug])/100,
            ];
        }
        return $rows;
    }
}

function productProfitReport(PDO $db, array $filters): array
{
    $today = businessToday();
    $end = new \DateTimeImmutable($today,new \DateTimeZone('Asia/Dhaka'));
    $week = $end->modify('-6 days')->format('Y-m-d');
    if ($filters && (array_diff(array_keys($filters),['from','to']) || !isset($filters['from'],$filters['to']))) {
        fail(422,'শুরু ও শেষের তারিখ দিন।');
    }
    $from = businessDate($filters['from'] ?? $week,$today);
    $to = businessDate($filters['to'] ?? $today,$today);
    $start = new \DateTimeImmutable($from,$end->getTimezone());
    if ($from>$to || $start->modify('+365 days')->format('Y-m-d')<$to) fail(422,'একসঙ্গে ১ থেকে ৩৬৬ দিন বেছে নিন।');
    $daily = [];
    for ($d=$start; $d->format('Y-m-d')<=$to; $d=$d->modify('+1 day')) $daily[$d->format('Y-m-d')] = [];
    // dailyDashboard uses the last key as today's calendar boundary.
    $daily[$today] = [];
    $products = new ProductCosts();
    $db->beginTransaction();
    try {
        $books = businessReport($db,compact('from','to'),true,$daily,$products);
        $snapshot = dailyDashboard($db,$daily);
        $db->commit();
    } catch (\Throwable $e) {
        $db->rollBack();
        throw $e;
    }

    $extra = $ads = $revenue = $legacy = 0;
    $reasons = [];
    foreach ($snapshot['days'] as $day) {
        if ($day['date']>$to) continue;
        $ads += $day['adExpense'];
        $revenue += $day['revenue'];
        $legacy += $day['legacy'];
        foreach ($day['issues'] as $issue) $reasons[$issue] = true;
        // Reuse exact daily manual ad precedence and exchange-rate safeguards.
        if ($day['source']==='meta') $extra += (int)round($day['metaSpend']*100);
        elseif (in_array($day['source'],['refresh','zone','rate'],true)) $reasons[$day['source']] = true;
    }
    if (isset($reasons['refresh']) || isset($reasons['zone']) || isset($reasons['rate'])) $extra = null;
    return compact('today','week','from','to','ads','revenue','legacy') + [
        'bookProfit'=>$books['profit'],'expenses'=>$books['expenses']-$ads,
        'meta'=>$extra===null ? null : $extra/100,
        'net'=>$books['profit']===null || $extra===null ? null : ($books['profit']*100-$extra)/100,
        'connected'=>$snapshot['connected'], 'checkedAt'=>$snapshot['checkedAt'],
        'issues'=>array_keys($reasons), 'rows'=>$products->finish($books,$ads,$extra),
    ];
}

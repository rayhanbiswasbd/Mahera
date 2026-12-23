<?php
declare(strict_types=1);

namespace Mahera;

use PDO;

// Read the saved snapshots only. A dashboard poll must never contact Meta or change the ledger.
function dailyDashboard(PDO $db, array $ledger): array
{
    $accounts = facebookAdsList($db)['accounts'];
    $checked = array_column($accounts, 'checkedAt');
    $today = array_key_last($ledger);
    $days = [];
    foreach (array_reverse($ledger, true) as $date=>$entry) {
        $metrics = ['impressions'=>0, 'clicks'=>0, 'purchases'=>null, 'messages'=>null];
        $spend = [];
        $paisa = 0;
        $missing = $zone = $rate = false;
        $details = [];
        foreach ($accounts as $account) {
            $currency = $account['currency'];
            // Missing rows in a complete Meta report mean no activity. An old aggregate
            // or a day outside the fetch window does not establish zero spend.
            $covered = isset($account['daily'], $account['since'], $account['until'])
                && $date >= $account['since'] && $date <= $account['until']
                // A report fetched during yesterday cannot stand for the completed day.
                && ($date !== $account['until'] || $date === $today);
            if ($covered && $date === $today && !in_array($account['timezone'], ['Asia/Dhaka','Asia/Dacca'], true)) {
                try {
                    $local = (new \DateTimeImmutable($account['checkedAt']))->setTimezone(new \DateTimeZone($account['timezone']));
                    if ($date > $local->format('Y-m-d')) $covered = false;
                } catch (\Exception) {
                    $covered = false;
                }
            }
            if (!in_array($account['timezone'], ['Asia/Dhaka','Asia/Dacca'], true)) $zone = true;
            $row = $account['daily'][$date] ?? null;
            $details[] = [
                'name'=>$account['name'], 'currency'=>$currency, 'timezone'=>$account['timezone'],
                'spend'=>$covered ? ($row['spend'] ?? '0') : null,
                'clicks'=>$covered ? (int)($row['clicks'] ?? 0) : null,
                'impressions'=>$covered ? (int)($row['impressions'] ?? 0) : null,
                'purchases'=>$row['purchases'] ?? null, 'messages'=>$row['messages'] ?? null,
            ];
            if (!$covered) {
                $missing = true;
                continue;
            }
            $amount = (float)($row['spend'] ?? 0);
            $spend[$currency] = ($spend[$currency] ?? 0) + $amount;
            $factor = $currency === 'BDT' ? 1 : ($account['bdtRate'] ?? null);
            if ($amount > 0 && !$factor) $rate = true;
            // Round per account and day before adding currencies in paisa.
            $paisa += round($amount * (float)$factor * 100);
            foreach (array_keys($metrics) as $key) {
                if (isset($row[$key])) $metrics[$key] = ($metrics[$key] ?? 0) + (int)$row[$key];
            }
        }
        $bdt = !$accounts || $rate || $missing ? null : $paisa / 100;
        $book = $entry['profit'];
        $ad = $entry['adExpense'];
        $source = $ad > 0 ? 'manual' : (!$accounts ? 'book' :
            ($missing ? 'refresh' : ($zone ? 'zone' : ($rate ? 'rate' : 'meta'))));
        $net = match ($source) {
            'book','manual' => $book,
            'meta' => $book === null ? null : round($book - $bdt, 2),
            default => null,
        };
        $days[] = [
            'date'=>$date, 'delivered'=>$entry['delivered'], 'revenue'=>$entry['revenue'],
            'issues'=>array_keys(array_filter(array_intersect_key($entry,
                array_flip(['missing','partial','unmatched','returnIssues'])))),
            'legacy'=>$entry['legacy'], 'bookProfit'=>$book, 'adExpense'=>$ad,
            'otherCost'=>$book === null ? null : $entry['revenue'] - $book - $ad,
            'net'=>$net, 'source'=>$source, 'metaSpend'=>$bdt, 'details'=>$details,
            'meta'=>!$accounts || $missing ? null : $metrics + ['spend'=>$spend],
            'zone'=>$zone, 'rate'=>$rate, 'missing'=>$missing,
        ];
    }
    return ['days'=>$days, 'connected'=>count($accounts), 'checkedAt'=>$checked ? min($checked) : null];
}

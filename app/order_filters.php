<?php
declare(strict_types=1);

namespace Mahera;

use PDO;

// Apply the same rules to tab counts, totals and rows before LIMIT or OFFSET.
// Browsing a list must not trigger a lookup or create the optional payment tables.
function applyOrderFilters(PDO $db, array $filters, string &$source, string &$where, array &$args): void
{
    $risk = $filters['risk'] ?? '';
    $threshold = $filters['riskThreshold'] ?? 70;
    $payment = $filters['advance'] ?? '';
    if (!in_array($risk, ['', 'below', 'above', 'empty', 'pending', 'failed', 'unchecked', 'unknown'], true)
        || !is_int($threshold) || $threshold < 1 || $threshold > 100
        || !in_array($payment, ['', 'with', 'none', 'partial', 'full'], true)) {
        fail(422, 'ফ্রড চেক ও অগ্রিম পেমেন্টের ফিল্টার ঠিক করুন।');
    }

    if ($risk !== '') {
        $scope = deliveryScope($db);
        if ($scope === null) {
            if ($risk !== 'unchecked') $where .= ' AND 0';
        } else {
            // Hash on this request only. No phone numbers or credentials in the rate table.
            $db->sqliteCreateFunction('mahera_rate_key', static fn($phone) => hash('sha256', $scope.':'.$phone), 1);
            $now = time();
            $db->sqliteCreateFunction('mahera_rate_bucket', static function ($key, $state, $ratio, $checkedAt)
                    use ($now, $threshold) {
                $saved = $state === null ? null : compact('state','ratio','checkedAt');
                $row = currentDeliveryRate($key, $saved, $now);
                if ($row === null) return 'unchecked';
                if ($row['ratio'] === null) return $row['state'];
                return $row['ratio'] < $threshold ? 'below' : 'above';
            }, 4);
            $columns = 'NULL,NULL,NULL';
            if (orderTableExists($db, 'web_fraud_rates')) {
                $source .= ' LEFT JOIN web_fraud_rates fr ON fr.lookupKey=mahera_rate_key(o.phone)';
                $columns = 'fr.state,fr.ratio,fr.checkedAt';
            }
            $where .= " AND mahera_rate_bucket(mahera_rate_key(o.phone),$columns)=?";
            $args[] = $risk;
        }
    }

    if ($payment !== '') {
        $amounts = ['0'];
        if (orderTableExists($db, 'web_advances')) {
            $source .= ' LEFT JOIN web_advances wa ON wa.orderId=o.id AND wa.isCurrent=1';
            array_unshift($amounts, 'wa.amount');
        }
        if (orderTableExists($db, 'manual_orders')) {
            $source .= ' LEFT JOIN manual_orders ma ON ma.orderId=o.id';
            // JSON1 is optional on the oldest supported SQLite builds.
            $db->sqliteCreateFunction('mahera_manual_advance', static function ($details) {
                if ($details === null) return null;
                return (int)(json_decode($details,true,16,JSON_THROW_ON_ERROR)['advance'] ?? 0);
            }, 1);
            array_unshift($amounts, 'mahera_manual_advance(ma.details)');
        }
        $amount = count($amounts) === 1 ? '0' : 'COALESCE('.implode(',', $amounts).')';
        $where .= match ($payment) {
            'with' => " AND $amount>0",
            'none' => " AND $amount=0",
            'partial' => " AND $amount>0 AND $amount<o.total",
            'full' => " AND $amount>0 AND $amount=o.total",
        };
    }
}

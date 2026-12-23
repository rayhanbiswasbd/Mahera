<?php
declare(strict_types=1);

function exerciseProductProfit(Closure $guest, Closure $admin, string $temp): void
{
    $path = '/api/admin/product-profit';
    $guest($path,null,401);
    $admin($path,[],405);
    foreach (['?from=2025-01-01','?to[]=2025-01-01&from=2025-01-01','?to=2025-02-29&from=2025-01-01',
        '?from=2021-01-01&to=2024-01-01','?from=2021-01-03&to=2021-01-02','?debug=1'] as $query) {
        $admin($path.$query,null,422);
    }
    $result = $admin($path);
    check($result['week']===$result['from'] && $result['today']===$result['to'],'Default seven-day product profit');
    $query = '?from='.$result['from'].'&to='.$result['to'];
    $summary = $admin('/api/admin/business'.$query)['summary'];
    check($result['bookProfit']===$summary['profit'] && $result['revenue']===$summary['revenue'],
        'Full product report retains ledger totals');
    foreach (['revenue','fees','refunds','returnExpenses','loss','exchangeCost','cost','recovery'] as $key) {
        check(array_sum(array_column($result['rows'],$key))===$summary[$key],'Product report preserves '.$key);
    }
    check(array_sum(array_column($result['rows'],'shipping')) + array_sum(array_column($result['rows'],'gross'))
        - array_sum(array_column($result['rows'],'discount'))===$result['revenue'],'Product price, delivery and discount reconcile');
    check($admin($path.$query)===$result,'Report reads are deterministic');
    $text = json_encode($result,JSON_THROW_ON_ERROR);
    foreach (['"phone"','"address"','"customer"','"credentials"','"orderId"','"reference"','"supplier"','"note"','"requestId"'] as $field) {
        check(!str_contains($text,$field),'No private field in product report');
    }
    $early = $admin($path.'?from=1900-01-01&to=1900-01-01');
    check(!$early['rows'] && $early['revenue']===0,'Empty product period remains empty');
}

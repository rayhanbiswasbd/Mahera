<?php
declare(strict_types=1);

namespace Mahera;

use PDO;

// Only recognized district names leave the server. Avoid guessing from road names,
// customer notes or telephone numbers. Historical addresses can lack a district.
function returnDistrict(string $address): string
{
    static $map;
    if (!isset($map)) {
        $map=[];
        $names='ঢাকা Dhaka|গাজীপুর Gazipur|নারায়ণগঞ্জ Narayanganj|নরসিংদী Narsingdi|মানিকগঞ্জ Manikganj|মুন্সিগঞ্জ Munshiganj|ফরিদপুর Faridpur|রাজবাড়ী Rajbari|মাদারীপুর Madaripur|শরীয়তপুর Shariatpur|গোপালগঞ্জ Gopalganj|কিশোরগঞ্জ Kishoreganj|টাঙ্গাইল Tangail|চট্টগ্রাম Chattogram Chittagong|কুমিল্লা Cumilla Comilla|চাঁদপুর Chandpur|ব্রাহ্মণবাড়িয়া Brahmanbaria|ফেনী Feni|নোয়াখালী Noakhali|লক্ষ্মীপুর Lakshmipur Laxmipur|কক্সবাজার Coxsbazar|বান্দরবান Bandarban|খাগড়াছড়ি Khagrachhari|রাঙামাটি Rangamati|রাজশাহী Rajshahi|চাঁপাইনবাবগঞ্জ Chapainawabganj|নওগাঁ Naogaon|নাটোর Natore|বগুড়া Bogura Bogra|জয়পুরহাট Joypurhat|পাবনা Pabna|সিরাজগঞ্জ Sirajganj|খুলনা Khulna|সাতক্ষীরা Satkhira|বাগেরহাট Bagerhat|যশোর Jashore Jessore|নড়াইল Narail|মাগুরা Magura|ঝিনাইদহ Jhenaidah|কুষ্টিয়া Kushtia|চুয়াডাঙ্গা Chuadanga|মেহেরপুর Meherpur|বরিশাল Barishal Barisal|ভোলা Bhola|পটুয়াখালী Patuakhali|বরগুনা Barguna|পিরোজপুর Pirojpur|ঝালকাঠি Jhalokathi Jhalokati|সিলেট Sylhet|মৌলভীবাজার Moulvibazar|হবিগঞ্জ Habiganj|সুনামগঞ্জ Sunamganj|রংপুর Rangpur|দিনাজপুর Dinajpur|গাইবান্ধা Gaibandha|কুড়িগ্রাম Kurigram|লালমনিরহাট Lalmonirhat|নীলফামারী Nilphamari|পঞ্চগড় Panchagarh|ঠাকুরগাঁও Thakurgaon|ময়মনসিংহ Mymensingh|জামালপুর Jamalpur|শেরপুর Sherpur|নেত্রকোনা Netrokona Netrakona';
        foreach (explode('|',$names) as $group) {
            $labels=explode(' ',$group);
            foreach ($labels as $label) $map[strtolower($label)]=$labels[0];
        }
    }
    $text=strtr(strtolower(trim($address)),['য়'=>'য়','ড়'=>'ড়','ঢ়'=>'ঢ়',"cox's bazar"=>'coxsbazar','coxs bazar'=>'coxsbazar']);
    if (preg_match('/(?:জেলা|district)\s*[:\-]?\s*([\p{L}\p{M}]+)/u',$text,$m)
        || preg_match('/(?:^|[,،\s])([\p{L}\p{M}]+)[।,. ]*$/u',$text,$m)) {
        return $map[$m[1]] ?? 'জেলা অজানা';
    }
    return 'জেলা অজানা';
}

// FIFO is replayed only when the selected orders include a posted loss.
// Unknown costs must not look like zero loss in the summary or an individual group.
final class ReturnDamages
{
    public array $values=[];
    public array $unknown=[];

    public function damage(?string $order, array $line, ?int $cost): void
    {
        if ($order===null) return;
        $sku=businessSku($line);
        if ($cost===null) $this->unknown[$order][$sku]=true;
        else $this->values[$order][$sku]=($this->values[$order][$sku] ?? 0)+$cost;
    }

    // Other movements are already accounted for by the normal business ledger.
    public function add(array $line, string $field, int $amount, ?string $orderId): void {}
    public function order(array $row, array $cases, int $fees, string $from, string $to): void {}
}

function returnAnalytics(PDO $db, array $filters): array
{
    if (array_diff(array_keys($filters),['from','to'])) fail(422,'রিপোর্টের সময়সীমা যাচাই করুন।');
    $today=businessToday();
    $to=businessDate($filters['to'] ?? $today,$today);
    $from=businessDate($filters['from'] ?? (new \DateTimeImmutable($to))->modify('-29 days')->format('Y-m-d'),$today);
    if ($from>$to || (new \DateTimeImmutable($from))->diff(new \DateTimeImmutable($to))->days>365) {
        fail(422,'শুরু ও শেষের তারিখ মিলিয়ে ১ থেকে ৩৬৬ দিন বাছুন।');
    }

    $db->beginTransaction();
    try {
        $range=[orderDay($from),orderDay($to,true)];
        $where=" WHERE o.createdAt>=? AND o.createdAt<?";
        $cases=[];
        if (orderTableExists($db,'return_cases')) {
            $adjust=orderTableExists($db,'return_adjustments')
                ? '(SELECT a.payload FROM return_adjustments a WHERE a.caseId=r.id ORDER BY a.revision DESC LIMIT 1)' : 'NULL';
            $read=$db->prepare("SELECT r.orderId,r.type,r.items,r.refund,$adjust AS posting FROM return_cases r
                JOIN orders o ON r.orderId=o.id $where AND r.status='completed'");
            $read->execute($range);
            foreach ($read as $case) $cases[$case['orderId']][]=$case;
        }
        $losses=new ReturnDamages();
        if ($cases || orderTableExists($db,'partial_deliveries')) {
            $daily=null;
            businessReport($db,['from'=>'1900-01-01','to'=>$today],true,$daily,$losses);
        }
        $values=''; $join='';
        foreach (['manual_orders'=>['m','m.details AS details'],'order_utm'=>['u','u.campaign,u.campaignId,u.source'],
            'partial_deliveries'=>['p','p.kept,p.damaged']] as $table=>[$alias,$cols]) {
            if (!orderTableExists($db,$table)) continue;
            $values.=','.$cols;
            $join.=" LEFT JOIN $table $alias ON $alias.orderId=o.id";
        }
        $read=$db->prepare("SELECT o.id,o.status,o.product,o.slug,o.size,o.variant,o.quantity,o.total,o.address,o.zone
            $values FROM orders o $join $where ORDER BY o.createdAt DESC,o.id");
        $read->execute($range);
        $summary=array_fill_keys(['orders','cancelled','returned','exchange','partial','cancelledValue','refund','expense','damage','damageCost','unposted'],0);
        $groups=['product'=>[],'size'=>[],'district'=>[],'zone'=>[],'campaign'=>[]];
        foreach ($read as $o) {
            $summary['orders']++;
            $cancel=$o['status']==='cancelled';
            $full=$o['status']==='returned';
            if ($cancel) {
                $summary['cancelled']++;
                $summary['cancelledValue']+=$o['total'];
            }
            if ($o['status']==='partial') $summary['partial']++;
            $items=isset($o['details'])?json_decode($o['details'],true,16,JSON_THROW_ON_ERROR)['items']:[$o];
            $returned=$exchange=$damaged=$charges=[];
            if ($full) $returned=array_fill_keys(array_keys($items),true);
            if ($o['status']==='partial' && isset($o['kept'])) {
                $kept=json_decode($o['kept'],true,16,JSON_THROW_ON_ERROR);
                foreach ($items as $i=>$line) if (($kept[$i] ?? $line['quantity'])<$line['quantity']) $returned[$i]=true;
                $damaged=json_decode($o['damaged'],true,16,JSON_THROW_ON_ERROR);
            }
            foreach ($cases[$o['id']] ?? [] as $case) {
                $summary['refund']+=$case['refund'];
                $post=$case['posting'] ? json_decode($case['posting'],true,16,JSON_THROW_ON_ERROR) : null;
                if (!$post || $post['void']) { $post=null; $summary['unposted']++; }
                else $summary['expense']+=$post['expense'];
                $parts=json_decode($case['items'],true,16,JSON_THROW_ON_ERROR);
                $shares=productShares($post['expense'] ?? 0,array_column($parts,'quantity'));
                foreach ($parts as $j=>$line) {
                    if ($case['type']==='exchange') $exchange[$line['index']]=true;
                    else $returned[$line['index']]=true;
                    $idx=$line['index'];
                    $charges[$idx]=($charges[$idx] ?? 0)+$shares[$j];
                    if ($post) $damaged[$idx]=($damaged[$idx] ?? 0)+$line['quantity']-$post['resalable'][$j];
                }
            }
            $summary['damage']+=array_sum($damaged);
            if ($returned) $summary['returned']++;
            if ($exchange) $summary['exchange']++;
            $campaign=($o['campaign'] ?? '') ?: ($o['source'] ?? '');
            if ($campaign==='' && ($o['campaignId'] ?? '')!=='') $campaign='ID';
            if (($o['campaignId'] ?? '')!=='') $campaign.=' · '.$o['campaignId'];
            $campaign=trim($campaign) ?: 'UTM নেই';
            $tags=[
                'zone'=>$o['zone']==='inside'?'ঢাকার ভেতরে':'ঢাকার বাইরে',
                'district'=>returnDistrict($o['address']),
                'campaign'=>$campaign
            ];
            // Count a mixed order only once per group. A return on one line
            // must not label its unrelated products as returned.
            $seen=$used=[];
            foreach ($items as $i=>$line) {
                $product=$line['product'];
                $cost=0;
                $sku=businessSku($line);
                if (($damaged[$i] ?? 0)>0 && !isset($used[$sku])) {
                    $used[$sku]=true;
                    $cost=isset($losses->unknown[$o['id']][$sku]) ? null : ($losses->values[$o['id']][$sku] ?? null);
                    if ($cost===null) $summary['damageCost']=null;
                    elseif ($summary['damageCost']!==null) $summary['damageCost']+=$cost;
                }
                $size=$product.' · '.$line['variant'].($line['size']!==''?' · '.$line['size']:'');
                foreach (['product'=>$product,'size'=>$size]+$tags as $dimension=>$label) {
                    $key=match($dimension) {
                        'product'=>$line['slug'],'size'=>businessSku($line),
                        'campaign'=>($o['campaignId'] ?? '')!==''?'id:'.$o['campaignId']:'name:'.$label,
                        default=>$label,
                    };
                    $seen[$dimension][$key] ??= ['label'=>$label,'returned'=>0,'exchange'=>0,'loss'=>0];
                    if ($cost===null) $seen[$dimension][$key]['loss']=null;
                    elseif ($seen[$dimension][$key]['loss']!==null) $seen[$dimension][$key]['loss']+=$cost+($charges[$i] ?? 0);
                    if (isset($returned[$i])) $seen[$dimension][$key]['returned']=1;
                    if (isset($exchange[$i])) $seen[$dimension][$key]['exchange']=1;
                }
            }
            foreach ($seen as $dim=>$buckets) {
                foreach ($buckets as $key=>$item) {
                    $groups[$dim][$key] ??= ['label'=>$item['label'],'orders'=>0,'returned'=>0,'exchange'=>0,'loss'=>0,'cancelled'=>0];
                    $groups[$dim][$key]['orders']++;
                    if ($item['loss']===null) $groups[$dim][$key]['loss']=null;
                    elseif ($groups[$dim][$key]['loss']!==null) $groups[$dim][$key]['loss']+=$item['loss'];
                    $groups[$dim][$key]['returned']+=$item['returned'];
                    $groups[$dim][$key]['exchange']+=$item['exchange'];
                    $groups[$dim][$key]['cancelled']+=(int)$cancel;
                }
            }
        }
        foreach ($groups as $dim=>$rows) $groups[$dim]=array_values($rows);
        $db->commit();
        return compact('from','to','today','summary','groups');
    } catch (\Throwable $e) {
        $db->rollBack();
        throw $e;
    }
}

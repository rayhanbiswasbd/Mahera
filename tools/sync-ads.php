<?php
declare(strict_types=1);

namespace Mahera;

use PDO;

// Run from a scheduler under the same private storage and OS user as PHP.
// This entry point cannot be triggered via a public URL or turn on syncing.
if (PHP_SAPI!=='cli') {
    http_response_code(404);
    exit;
}

define('MAHERA_RENDER',true);
require_once dirname(__DIR__).'/app/api.php';
require_once dirname(__DIR__).'/app/ads_sync.php';

try {
    $storage = getenv('MAHERA_STORAGE') ?: dirname(__DIR__).'/storage';
    // OPEN_READWRITE without OPEN_CREATE avoids initializing an empty store
    // when a scheduler has the wrong storage path.
    $db = new PDO('sqlite:'.$storage.'/mahera.sqlite',null,null,[
        PDO::SQLITE_ATTR_OPEN_FLAGS=>PDO::SQLITE_OPEN_READWRITE,
        PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC,
        PDO::ATTR_TIMEOUT=>5,
    ]);
    $updated = 0;
    // Bound work per invocation. Another tab or scheduled process can pick
    // up remaining accounts without duplicating work or losing the queue.
    for ($i=0; $i<10; $i++) {
        $state = adsSync($db,$storage,['action'=>'tick'],__NAMESPACE__.'\\facebookAdsHttp');
        $updated += $state['updated'];
        if (!$state['nextAt'] || $state['running'] || strtotime($state['nextAt'])>time()) break;
    }
    printf("Ads sync %s, refreshed %d, awaiting retry %d.\n",
        $state['enabled'] ? 'enabled' : 'disabled',$updated,$state['failed']);
} catch (\Throwable) {
    fwrite(STDERR,"Ads sync unavailable. Check the Mahera storage path and PHP configuration.\n");
    exit(1);
}

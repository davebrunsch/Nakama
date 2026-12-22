<?php

declare(strict_types=1);

namespace Nakama\Routes;

use Nakama\Auth\Session;
use Nakama\Database;
use Nakama\HttpException;
use Nakama\Request;
use Nakama\Response;
use Nakama\Router;
use Nakama\Utils\Validation;
use PDO;

final class ShareRoutes
{
    public static function register(Router $router): void
    {
        $router->get('/api/share/links', [self::class, 'listLinks']);
        $router->post('/api/share/links', [self::class, 'createLink']);
        $router->delete('/api/share/links/:id', [self::class, 'deleteLink']);
        $router->get('/api/share/reservations', [self::class, 'listReservations']);
        $router->get('/api/share/public/:token', [self::class, 'getPublicShare']);
        $router->post('/api/share/public/:token/reserve', [self::class, 'reservePublicItem']);
    }

    public static function listLinks(Request $req): never
    {
        Session::requireParent($req);
        $pdo = Database::require();

        $links = $pdo->query('
            SELECT
                sl.id,
                sl.token,
                sl.child_id,
                u.display_name AS child_display_name,
                sl.label,
                sl.expires_at,
                sl.created_at
            FROM share_links sl
            INNER JOIN users u ON sl.child_id = u.id
            ORDER BY sl.created_at DESC, sl.id DESC
        ')->fetchAll(PDO::FETCH_ASSOC);

        $resCountByLink = [];
        foreach ($pdo->query('SELECT share_link_id, COUNT(*) AS cnt FROM gift_reservations GROUP BY share_link_id')->fetchAll(PDO::FETCH_ASSOC) as $r) {
            $resCountByLink[(int) $r['share_link_id']] = (int) $r['cnt'];
        }

        $now = time();
        $result = [];
        foreach ($links as $l) {
            $id = (int) $l['id'];
            $expTs = strtotime((string) $l['expires_at'] . ' UTC') ?: 0;
            $result[] = [
                'id' => $id,
                'token' => (string) $l['token'],
                'childId' => (int) $l['child_id'],
                'childDisplayName' => (string) $l['child_display_name'],
                'label' => (string) $l['label'],
                'expiresAt' => Validation::formatIsoDate($l['expires_at']),
                'createdAt' => Validation::formatIsoDate($l['created_at']),
                'reservationCount' => $resCountByLink[$id] ?? 0,
                'isExpired' => $expTs < $now,
            ];
        }

        Response::json(['links' => $result]);
    }

    public static function createLink(Request $req): never
    {
        $user = Session::requireParent($req);
        $pdo = Database::require();

        $body = $req->json();
        if (!is_array($body)) {
            throw new HttpException('Données invalides', 400);
        }

        $childId = isset($body['childId']) && is_int($body['childId']) ? $body['childId'] : 0;
        $label = isset($body['label']) && is_string($body['label']) ? trim($body['label']) : '';
        $expiresInDays = isset($body['expiresInDays']) && is_int($body['expiresInDays']) ? $body['expiresInDays'] : 30;

        if ($childId <= 0 || $label === '' || mb_strlen($label) > 120 || $expiresInDays < 1 || $expiresInDays > 365) {
            throw new HttpException('Données invalides', 400);
        }

        $token = bin2hex(random_bytes(24));
        $expiresTs = time() + ($expiresInDays * 86400);
        $expiresSql = gmdate('Y-m-d H:i:s', $expiresTs);

        $ins = $pdo->prepare('
            INSERT INTO share_links (token, child_id, created_by_parent_id, label, expires_at)
            VALUES (?, ?, ?, ?, ?)
        ');
        $ins->execute([$token, $childId, $user['id'], $label, $expiresSql]);

        Response::json([
            'id' => (int) $pdo->lastInsertId(),
            'token' => $token,
            'urlPath' => '/share/' . $token,
            'expiresAt' => gmdate('Y-m-d\TH:i:s.000\Z', $expiresTs),
        ], 201);
    }

    public static function deleteLink(Request $req): never
    {
        Session::requireParent($req);
        $pdo = Database::require();

        $id = $req->paramInt('id');
        if ($id <= 0) {
            throw new HttpException('Identifiant invalide', 400);
        }

        $del = $pdo->prepare('DELETE FROM share_links WHERE id = ?');
        $del->execute([$id]);

        Response::json(['ok' => true]);
    }

    public static function listReservations(Request $req): never
    {
        Session::requireParent($req);
        $pdo = Database::require();

        $rows = $pdo->query('SELECT * FROM gift_reservations ORDER BY id ASC')->fetchAll(PDO::FETCH_ASSOC);
        $reservations = [];
        foreach ($rows as $r) {
            $reservations[] = [
                'id' => (int) $r['id'],
                'shareLinkId' => (int) $r['share_link_id'],
                'childId' => (int) $r['child_id'],
                'itemType' => (string) $r['item_type'],
                'childSeriesId' => $r['child_series_id'] !== null ? (int) $r['child_series_id'] : null,
                'volumeNumber' => $r['volume_number'] !== null ? (int) $r['volume_number'] : null,
                'wishlistItemId' => $r['wishlist_item_id'] !== null ? (int) $r['wishlist_item_id'] : null,
                'reservedByName' => (string) $r['reserved_by_name'],
                'createdAt' => Validation::formatIsoDate($r['created_at']),
            ];
        }

        Response::json(['reservations' => $reservations]);
    }

    public static function getPublicShare(Request $req): never
    {
        $pdo = Database::require();
        $token = $req->param('token');

        $linkStmt = $pdo->prepare('
            SELECT
                sl.id,
                sl.child_id,
                u.display_name AS child_display_name,
                sl.label,
                sl.expires_at
            FROM share_links sl
            INNER JOIN users u ON sl.child_id = u.id
            WHERE sl.token = ? AND sl.expires_at > UTC_TIMESTAMP()
            LIMIT 1
        ');
        $linkStmt->execute([$token]);
        $link = $linkStmt->fetch(PDO::FETCH_ASSOC);
        if (!is_array($link)) {
            throw new HttpException('Ce lien de partage est invalide ou a expiré.', 404);
        }

        $childId = (int) $link['child_id'];

        $resStmt = $pdo->prepare('SELECT * FROM gift_reservations WHERE child_id = ?');
        $resStmt->execute([$childId]);
        $reservedVolumeKeys = [];
        $reservedWishlistIds = [];

        foreach ($resStmt->fetchAll(PDO::FETCH_ASSOC) as $r) {
            if ($r['item_type'] === 'VOLUME' && $r['child_series_id'] !== null && $r['volume_number'] !== null) {
                $reservedVolumeKeys[(int) $r['child_series_id'] . ':' . (int) $r['volume_number']] = true;
            } elseif ($r['item_type'] === 'WISHLIST' && $r['wishlist_item_id'] !== null) {
                $reservedWishlistIds[(int) $r['wishlist_item_id']] = true;
            }
        }

        $seriesStmt = $pdo->prepare('
            SELECT
                cs.id AS child_series_id,
                cs.tracked_edition,
                cs.total_volumes_edition_fr,
                sc.title_fr,
                sc.cover_url
            FROM child_series cs
            INNER JOIN series_catalog sc ON cs.series_catalog_id = sc.id
            WHERE cs.child_id = ?
            ORDER BY sc.title_fr ASC
        ');
        $seriesStmt->execute([$childId]);
        $seriesRows = $seriesStmt->fetchAll(PDO::FETCH_ASSOC);

        $volsBySeries = [];
        if (count($seriesRows) > 0) {
            $ids = array_map(static fn(array $s): int => (int) $s['child_series_id'], $seriesRows);
            $ph = implode(',', array_fill(0, count($ids), '?'));
            $volStmt = $pdo->prepare("SELECT * FROM volumes WHERE child_series_id IN ($ph) AND category = 'MAIN'");
            $volStmt->execute($ids);
            foreach ($volStmt->fetchAll(PDO::FETCH_ASSOC) as $v) {
                $volsBySeries[(int) $v['child_series_id']][] = $v;
            }
        }

        $nextVolumes = [];
        foreach ($seriesRows as $s) {
            $csId = (int) $s['child_series_id'];
            $sVols = $volsBySeries[$csId] ?? [];
            $covered = [];
            $volByNum = [];
            $maxOwned = 0;

            foreach ($sVols as $v) {
                $volNum = (int) $v['volume_number'];
                $volByNum[$volNum] = $v;
                if ($v['status'] === 'OWNED' || $v['status'] === 'LOANED') {
                    $end = ($v['volume_number_end'] !== null && (int) $v['volume_number_end'] >= $volNum)
                        ? (int) $v['volume_number_end']
                        : $volNum;
                    for ($n = $volNum; $n <= $end; $n++) {
                        $covered[$n] = true;
                        if ($n > $maxOwned) {
                            $maxOwned = $n;
                        }
                    }
                }
            }

            $totalEd = (int) $s['total_volumes_edition_fr'];
            $upper = $totalEd > 0 ? $totalEd : ($maxOwned + 1);

            for ($n = 1; $n <= $upper; $n++) {
                if (!isset($covered[$n])) {
                    $existing = $volByNum[$n] ?? null;
                    if (
                        ($existing !== null && ($existing['secret_gift_status'] ?? '') === 'BOUGHT_SECRET') ||
                        isset($reservedVolumeKeys[$csId . ':' . $n])
                    ) {
                        continue;
                    }
                    $nextVolumes[] = [
                        'childSeriesId' => $csId,
                        'seriesTitle' => (string) $s['title_fr'],
                        'coverUrl' => $s['cover_url'] !== null ? (string) $s['cover_url'] : null,
                        'trackedEdition' => (string) $s['tracked_edition'],
                        'volumeNumber' => $n,
                    ];
                    break;
                }
            }
        }

        $wishStmt = $pdo->prepare('
            SELECT id, title, image_url, child_notes, gift_status
            FROM wishlist_items
            WHERE child_id = ? AND is_parent_secret = 0
            ORDER BY id ASC
        ');
        $wishStmt->execute([$childId]);
        $availableWishlist = [];
        foreach ($wishStmt->fetchAll(PDO::FETCH_ASSOC) as $w) {
            $wId = (int) $w['id'];
            if (
                $w['gift_status'] !== 'BOUGHT' &&
                $w['gift_status'] !== 'GIFTED' &&
                !isset($reservedWishlistIds[$wId])
            ) {
                $availableWishlist[] = [
                    'id' => $wId,
                    'title' => (string) $w['title'],
                    'imageUrl' => $w['image_url'] !== null ? (string) $w['image_url'] : null,
                    'childNotes' => $w['child_notes'] !== null ? (string) $w['child_notes'] : null,
                ];
            }
        }

        $favStmt = $pdo->prepare('
            SELECT
                fc.`rank`,
                cc.name,
                cc.image_url,
                sc.title_fr AS series_title
            FROM favorite_characters fc
            INNER JOIN child_series cs ON fc.child_series_id = cs.id
            INNER JOIN series_catalog sc ON cs.series_catalog_id = sc.id
            INNER JOIN characters_catalog cc ON fc.character_catalog_id = cc.id
            WHERE cs.child_id = ?
            ORDER BY fc.`rank` ASC
        ');
        $favStmt->execute([$childId]);
        $favChars = [];
        foreach ($favStmt->fetchAll(PDO::FETCH_ASSOC) as $fc) {
            $favChars[] = [
                'rank' => (int) $fc['rank'],
                'name' => (string) $fc['name'],
                'imageUrl' => $fc['image_url'] !== null ? (string) $fc['image_url'] : null,
                'seriesTitle' => (string) $fc['series_title'],
            ];
        }

        Response::json([
            'childName' => (string) $link['child_display_name'],
            'label' => (string) $link['label'],
            'expiresAt' => Validation::formatIsoDate($link['expires_at']),
            'nextVolumes' => $nextVolumes,
            'wishlist' => $availableWishlist,
            'favoriteCharacters' => $favChars,
        ]);
    }

    public static function reservePublicItem(Request $req): never
    {
        $pdo = Database::require();
        $token = $req->param('token');

        $linkStmt = $pdo->prepare('
            SELECT * FROM share_links WHERE token = ? AND expires_at > UTC_TIMESTAMP() LIMIT 1
        ');
        $linkStmt->execute([$token]);
        $link = $linkStmt->fetch(PDO::FETCH_ASSOC);
        if (!is_array($link)) {
            throw new HttpException('Lien invalide ou expiré', 404);
        }

        $body = $req->json();
        if (!is_array($body)) {
            throw new HttpException('Données invalides', 400);
        }

        $itemType = isset($body['itemType']) && is_string($body['itemType']) ? $body['itemType'] : '';
        if (!in_array($itemType, ['VOLUME', 'WISHLIST'], true)) {
            throw new HttpException('Données invalides', 400);
        }

        $reservedByName = isset($body['reservedByName']) && is_string($body['reservedByName'])
            ? trim($body['reservedByName'])
            : '';
        if ($reservedByName === '') {
            throw new HttpException('Indiquez votre prénom', 400);
        }
        if (mb_strlen($reservedByName) > 120) {
            throw new HttpException('Données invalides', 400);
        }

        $linkId = (int) $link['id'];
        $childId = (int) $link['child_id'];

        if ($itemType === 'VOLUME') {
            $childSeriesId = isset($body['childSeriesId']) && is_int($body['childSeriesId']) ? $body['childSeriesId'] : 0;
            $volumeNumber = isset($body['volumeNumber']) && is_int($body['volumeNumber']) ? $body['volumeNumber'] : -1;
            if ($childSeriesId <= 0 || $volumeNumber < 0 || $volumeNumber > 500) {
                throw new HttpException('Série et tome requis', 400);
            }

            $chk = $pdo->prepare("
                SELECT id FROM gift_reservations
                WHERE child_id = ? AND item_type = 'VOLUME' AND child_series_id = ? AND volume_number = ?
                LIMIT 1
            ");
            $chk->execute([$childId, $childSeriesId, $volumeNumber]);
            if ($chk->fetchColumn() !== false) {
                throw new HttpException('Déjà réservé par un proche !', 409);
            }

            $ins = $pdo->prepare("
                INSERT INTO gift_reservations (share_link_id, child_id, item_type, child_series_id, volume_number, reserved_by_name)
                VALUES (?, ?, 'VOLUME', ?, ?, ?)
            ");
            $ins->execute([$linkId, $childId, $childSeriesId, $volumeNumber, $reservedByName]);
        } else {
            $wishlistItemId = isset($body['wishlistItemId']) && is_int($body['wishlistItemId']) ? $body['wishlistItemId'] : 0;
            if ($wishlistItemId <= 0) {
                throw new HttpException('Article requis', 400);
            }

            $chk = $pdo->prepare("
                SELECT id FROM gift_reservations
                WHERE child_id = ? AND item_type = 'WISHLIST' AND wishlist_item_id = ?
                LIMIT 1
            ");
            $chk->execute([$childId, $wishlistItemId]);
            if ($chk->fetchColumn() !== false) {
                throw new HttpException('Déjà réservé par un proche !', 409);
            }

            $ins = $pdo->prepare("
                INSERT INTO gift_reservations (share_link_id, child_id, item_type, wishlist_item_id, reserved_by_name)
                VALUES (?, ?, 'WISHLIST', ?, ?)
            ");
            $ins->execute([$linkId, $childId, $wishlistItemId, $reservedByName]);
        }

        Response::json(['ok' => true], 201);
    }
}

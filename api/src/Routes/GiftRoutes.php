<?php

declare(strict_types=1);

namespace Nakama\Routes;

use Nakama\Auth\Session;
use Nakama\Database;
use Nakama\HttpException;
use Nakama\Request;
use Nakama\Response;
use Nakama\Router;
use Nakama\Services\AniListService;
use Nakama\Utils\Validation;
use PDO;

final class GiftRoutes
{
    public static function register(Router $router): void
    {
        $router->get('/api/gifts/series/:childSeriesId/characters', [self::class, 'listSeriesCharacters']);
        $router->post('/api/gifts/series/:childSeriesId/characters', [self::class, 'setTopCharacter']);
        $router->get('/api/gifts/memo', [self::class, 'getMemo']);
        $router->get('/api/gifts/to-buy', [self::class, 'getToBuy']);
        $router->post('/api/gifts/volumes/secret', [self::class, 'handleSecretVolume']);
        $router->get('/api/gifts/wishlist', [self::class, 'listWishlist']);
        $router->post('/api/gifts/wishlist', [self::class, 'createWishlist']);
        $router->patch('/api/gifts/wishlist/:id', [self::class, 'updateWishlist']);
        $router->delete('/api/gifts/wishlist/:id', [self::class, 'deleteWishlist']);
    }

    public static function listSeriesCharacters(Request $req): never
    {
        Session::requireAuth($req);
        $pdo = Database::require();

        $childSeriesId = $req->paramInt('childSeriesId');
        if ($childSeriesId <= 0) {
            throw new HttpException('Identifiant invalide', 400);
        }

        $csStmt = $pdo->prepare('
            SELECT cs.id, cs.series_catalog_id, sc.anilist_id
            FROM child_series cs
            INNER JOIN series_catalog sc ON cs.series_catalog_id = sc.id
            WHERE cs.id = ?
            LIMIT 1
        ');
        $csStmt->execute([$childSeriesId]);
        $cs = $csStmt->fetch(PDO::FETCH_ASSOC);
        if (!is_array($cs)) {
            throw new HttpException('Série introuvable', 404);
        }

        $seriesCatalogId = (int) $cs['series_catalog_id'];
        $charStmt = $pdo->prepare('SELECT * FROM characters_catalog WHERE series_catalog_id = ? ORDER BY id ASC');
        $charStmt->execute([$seriesCatalogId]);
        $chars = $charStmt->fetchAll(PDO::FETCH_ASSOC);

        if (count($chars) === 0 && !empty($cs['anilist_id'])) {
            try {
                $media = AniListService::getMangaById((int) $cs['anilist_id']);
                $fetchedChars = $media['characters'] ?? [];
                if (is_array($fetchedChars) && count($fetchedChars) > 0) {
                    $ins = $pdo->prepare('
                        INSERT INTO characters_catalog (series_catalog_id, anilist_char_id, name, image_url)
                        VALUES (?, ?, ?, ?)
                    ');
                    foreach ($fetchedChars as $ch) {
                        $ins->execute([
                            $seriesCatalogId,
                            (int) $ch['anilistCharId'],
                            mb_substr((string) $ch['name'], 0, 160),
                            $ch['imageUrl'] !== null ? mb_substr((string) $ch['imageUrl'], 0, 512) : null,
                        ]);
                    }
                    $charStmt->execute([$seriesCatalogId]);
                    $chars = $charStmt->fetchAll(PDO::FETCH_ASSOC);
                }
            } catch (\Throwable) {
                // Non-blocking AniList lazy load failure
            }
        }

        $favStmt = $pdo->prepare('
            SELECT character_catalog_id, `rank`
            FROM favorite_characters
            WHERE child_series_id = ?
            ORDER BY `rank` ASC
        ');
        $favStmt->execute([$childSeriesId]);
        $rankByCharId = [];
        foreach ($favStmt->fetchAll(PDO::FETCH_ASSOC) as $f) {
            $rankByCharId[(int) $f['character_catalog_id']] = (int) $f['rank'];
        }

        $result = [];
        foreach ($chars as $ch) {
            $id = (int) $ch['id'];
            $result[] = [
                'id' => $id,
                'seriesCatalogId' => (int) $ch['series_catalog_id'],
                'anilistCharId' => (int) $ch['anilist_char_id'],
                'name' => (string) $ch['name'],
                'imageUrl' => $ch['image_url'] !== null ? (string) $ch['image_url'] : null,
                'rank' => $rankByCharId[$id] ?? null,
            ];
        }

        Response::json(['characters' => $result]);
    }

    public static function setTopCharacter(Request $req): never
    {
        $user = Session::requireAuth($req);
        $pdo = Database::require();

        $childSeriesId = $req->paramInt('childSeriesId');
        $stmt = $pdo->prepare('SELECT child_id FROM child_series WHERE id = ? LIMIT 1');
        $stmt->execute([$childSeriesId]);
        $cs = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!is_array($cs)) {
            throw new HttpException('Série introuvable', 404);
        }
        if ($user['role'] === 'CHILD' && (int) $cs['child_id'] !== $user['id']) {
            throw new HttpException('Modification non autorisée', 403);
        }

        $body = $req->json();
        if (!is_array($body) || !isset($body['characterCatalogId']) || !is_int($body['characterCatalogId']) || $body['characterCatalogId'] <= 0) {
            throw new HttpException('Données invalides', 400);
        }
        if (!array_key_exists('rank', $body)) {
            throw new HttpException('Données invalides', 400);
        }
        $rank = $body['rank'];
        if ($rank !== null && (!is_int($rank) || $rank < 1 || $rank > 3)) {
            throw new HttpException('Données invalides', 400);
        }

        $characterCatalogId = $body['characterCatalogId'];

        $delChar = $pdo->prepare('DELETE FROM favorite_characters WHERE child_series_id = ? AND character_catalog_id = ?');
        $delChar->execute([$childSeriesId, $characterCatalogId]);

        if ($rank !== null) {
            $delRank = $pdo->prepare('DELETE FROM favorite_characters WHERE child_series_id = ? AND `rank` = ?');
            $delRank->execute([$childSeriesId, $rank]);

            $ins = $pdo->prepare('
                INSERT INTO favorite_characters (child_series_id, character_catalog_id, `rank`)
                VALUES (?, ?, ?)
            ');
            $ins->execute([$childSeriesId, $characterCatalogId, $rank]);
        }

        Response::json(['ok' => true]);
    }

    public static function getMemo(Request $req): never
    {
        Session::requireParent($req);
        $pdo = Database::require();

        $rows = $pdo->query('
            SELECT
                fc.id AS fav_id,
                fc.`rank`,
                cs.child_id,
                u.display_name AS child_display_name,
                u.avatar_color AS child_avatar_color,
                sc.id AS series_catalog_id,
                sc.title_fr AS series_title,
                cc.id AS character_catalog_id,
                cc.name AS character_name,
                cc.image_url AS character_image_url
            FROM favorite_characters fc
            INNER JOIN child_series cs ON fc.child_series_id = cs.id
            INNER JOIN users u ON cs.child_id = u.id
            INNER JOIN series_catalog sc ON cs.series_catalog_id = sc.id
            INNER JOIN characters_catalog cc ON fc.character_catalog_id = cc.id
            ORDER BY u.display_name ASC, sc.title_fr ASC, fc.`rank` ASC
        ')->fetchAll(PDO::FETCH_ASSOC);

        $memo = [];
        foreach ($rows as $r) {
            $memo[] = [
                'favId' => (int) $r['fav_id'],
                'rank' => (int) $r['rank'],
                'childId' => (int) $r['child_id'],
                'childDisplayName' => (string) $r['child_display_name'],
                'childAvatarColor' => (string) $r['child_avatar_color'],
                'seriesCatalogId' => (int) $r['series_catalog_id'],
                'seriesTitle' => (string) $r['series_title'],
                'characterCatalogId' => (int) $r['character_catalog_id'],
                'characterName' => (string) $r['character_name'],
                'characterImageUrl' => $r['character_image_url'] !== null ? (string) $r['character_image_url'] : null,
            ];
        }

        Response::json(['memo' => $memo]);
    }

    public static function getToBuy(Request $req): never
    {
        Session::requireParent($req);
        $pdo = Database::require();

        $allSeries = $pdo->query('
            SELECT
                cs.id AS child_series_id,
                cs.child_id,
                cs.series_catalog_id,
                u.display_name AS child_display_name,
                u.avatar_color AS child_avatar_color,
                cs.tracked_edition,
                cs.total_volumes_edition_fr,
                cs.tracking_status,
                cs.location,
                cs.custom_title_fr,
                sc.title_fr,
                sc.cover_url
            FROM child_series cs
            INNER JOIN users u ON cs.child_id = u.id
            INNER JOIN series_catalog sc ON cs.series_catalog_id = sc.id
            ORDER BY u.display_name ASC, sc.title_fr ASC
        ')->fetchAll(PDO::FETCH_ASSOC);

        $volsBySeries = [];
        $coveredBySeries = [];

        if (count($allSeries) > 0) {
            $ids = array_map(static fn(array $s): int => (int) $s['child_series_id'], $allSeries);
            $ph = implode(',', array_fill(0, count($ids), '?'));
            $volStmt = $pdo->prepare("SELECT * FROM volumes WHERE child_series_id IN ($ph) AND category = 'MAIN'");
            $volStmt->execute($ids);

            foreach ($volStmt->fetchAll(PDO::FETCH_ASSOC) as $v) {
                $csId = (int) $v['child_series_id'];
                $volsBySeries[$csId][] = $v;
                if ($v['status'] === 'OWNED' || $v['status'] === 'LOANED') {
                    $volNum = (int) $v['volume_number'];
                    $end = ($v['volume_number_end'] !== null && (int) $v['volume_number_end'] >= $volNum)
                        ? (int) $v['volume_number_end']
                        : $volNum;
                    for ($n = $volNum; $n <= $end; $n++) {
                        $coveredBySeries[$csId][$n] = true;
                    }
                }
            }
        }

        $userMap = [];
        foreach ($pdo->query('SELECT id, display_name FROM users')->fetchAll(PDO::FETCH_ASSOC) as $u) {
            $userMap[(int) $u['id']] = (string) $u['display_name'];
        }

        $items = [];
        foreach ($allSeries as $s) {
            if ($s['tracking_status'] === 'PAUSED' || $s['tracking_status'] === 'COMPLETED') {
                continue;
            }

            $csId = (int) $s['child_series_id'];
            $childId = (int) $s['child_id'];
            $catId = (int) $s['series_catalog_id'];
            $sVols = $volsBySeries[$csId] ?? [];
            $covered = $coveredBySeries[$csId] ?? [];

            $maxOwned = count($covered) > 0 ? max(array_keys($covered)) : 0;
            $totalEd = (int) $s['total_volumes_edition_fr'];
            $upper = $totalEd > 0 ? $totalEd : ($maxOwned + 1);
            $firstMissingAssigned = false;

            $siblingSeries = array_filter(
                $allSeries,
                static fn(array $other): bool => (int) $other['series_catalog_id'] === $catId && (int) $other['child_id'] !== $childId
            );

            for ($n = 1; $n <= $upper; $n++) {
                if (!isset($covered[$n])) {
                    $existing = Validation::findCoveringVolume($sVols, $n);
                    $isNext = !$firstMissingAssigned;
                    $firstMissingAssigned = true;

                    $siblingOwnedBy = [];
                    foreach ($siblingSeries as $other) {
                        $otherCsId = (int) $other['child_series_id'];
                        if (isset($coveredBySeries[$otherCsId][$n])) {
                            $siblingOwnedBy[] = [
                                'childDisplayName' => (string) $other['child_display_name'],
                                'location' => (string) $other['location'],
                            ];
                        }
                    }

                    $secretById = ($existing !== null && $existing['secret_bought_by_user_id'] !== null)
                        ? (int) $existing['secret_bought_by_user_id']
                        : null;

                    $items[] = [
                        'childSeriesId' => $csId,
                        'childId' => $childId,
                        'childDisplayName' => (string) $s['child_display_name'],
                        'childAvatarColor' => (string) $s['child_avatar_color'],
                        'seriesTitle' => !empty($s['custom_title_fr']) ? (string) $s['custom_title_fr'] : (string) $s['title_fr'],
                        'coverUrl' => $s['cover_url'] !== null ? (string) $s['cover_url'] : null,
                        'trackedEdition' => (string) $s['tracked_edition'],
                        'location' => (string) $s['location'],
                        'volumeNumber' => $n,
                        'isNextLogical' => $isNext,
                        'wantedAsCollector' => $existing !== null ? (bool) $existing['wanted_as_collector'] : false,
                        'secretGiftStatus' => $existing !== null ? (string) $existing['secret_gift_status'] : 'NONE',
                        'secretBoughtByName' => $secretById !== null ? ($userMap[$secretById] ?? null) : null,
                        'siblingOwnedBy' => $siblingOwnedBy,
                    ];
                }
            }
        }

        Response::json(['items' => $items]);
    }

    public static function handleSecretVolume(Request $req): never
    {
        $user = Session::requireParent($req);
        $pdo = Database::require();

        $body = $req->json();
        if (!is_array($body)) {
            throw new HttpException('Données invalides', 400);
        }

        $childSeriesId = isset($body['childSeriesId']) && is_int($body['childSeriesId']) ? $body['childSeriesId'] : 0;
        $volumeNumber = isset($body['volumeNumber']) && is_int($body['volumeNumber']) ? $body['volumeNumber'] : -1;
        $action = isset($body['action']) && is_string($body['action']) ? $body['action'] : '';

        if (
            $childSeriesId <= 0 ||
            $volumeNumber < 0 ||
            $volumeNumber > 500 ||
            !in_array($action, ['BUY_SECRET', 'GIFT_NOW', 'CANCEL_SECRET', 'BUY_DIRECT'], true)
        ) {
            throw new HttpException('Données invalides', 400);
        }

        $csStmt = $pdo->prepare('SELECT * FROM child_series WHERE id = ? LIMIT 1');
        $csStmt->execute([$childSeriesId]);
        $cs = $csStmt->fetch(PDO::FETCH_ASSOC);
        if (!is_array($cs)) {
            throw new HttpException('Série introuvable', 404);
        }

        $volStmt = $pdo->prepare("SELECT * FROM volumes WHERE child_series_id = ? AND category = 'MAIN'");
        $volStmt->execute([$childSeriesId]);
        $mainVols = $volStmt->fetchAll(PDO::FETCH_ASSOC);

        $existing = Validation::findCoveringVolume($mainVols, $volumeNumber);
        $editionVariant = match ((string) $cs['tracked_edition']) {
            'PERFECT' => 'PERFECT',
            'DOUBLE' => 'DOUBLE',
            default => 'CLASSIC',
        };

        if ($existing !== null) {
            $volId = (int) $existing['id'];
            if ($action === 'BUY_SECRET') {
                $up = $pdo->prepare("UPDATE volumes SET secret_gift_status = 'BOUGHT_SECRET', secret_bought_by_user_id = ? WHERE id = ?");
                $up->execute([$user['id'], $volId]);
            } elseif ($action === 'GIFT_NOW' || $action === 'BUY_DIRECT') {
                $up = $pdo->prepare("UPDATE volumes SET status = 'OWNED', secret_gift_status = 'NONE', secret_bought_by_user_id = NULL WHERE id = ?");
                $up->execute([$volId]);
            } elseif ($action === 'CANCEL_SECRET') {
                $up = $pdo->prepare("UPDATE volumes SET secret_gift_status = 'NONE', secret_bought_by_user_id = NULL WHERE id = ?");
                $up->execute([$volId]);
            }
            Response::json(['ok' => true]);
        }

        $status = ($action === 'GIFT_NOW' || $action === 'BUY_DIRECT') ? 'OWNED' : 'MISSING';
        $secretStatus = $action === 'BUY_SECRET' ? 'BOUGHT_SECRET' : 'NONE';
        $secretUser = $action === 'BUY_SECRET' ? $user['id'] : null;

        $ins = $pdo->prepare("
            INSERT INTO volumes (
                child_series_id, category, volume_number, edition_variant,
                status, secret_gift_status, secret_bought_by_user_id
            ) VALUES (?, 'MAIN', ?, ?, ?, ?, ?)
        ");
        $ins->execute([$childSeriesId, $volumeNumber, $editionVariant, $status, $secretStatus, $secretUser]);

        Response::json(['ok' => true], 201);
    }

    public static function listWishlist(Request $req): never
    {
        $user = Session::requireAuth($req);
        $pdo = Database::require();
        $isParent = $user['role'] === 'PARENT';

        $sql = '
            SELECT
                w.*,
                u.display_name AS child_display_name,
                u.avatar_color AS child_avatar_color
            FROM wishlist_items w
            INNER JOIN users u ON w.child_id = u.id
        ';

        if ($isParent) {
            $rows = $pdo->query($sql . ' ORDER BY u.display_name ASC, w.id ASC')->fetchAll(PDO::FETCH_ASSOC);
        } else {
            $stmt = $pdo->prepare($sql . ' WHERE w.child_id = ? AND w.is_parent_secret = 0 ORDER BY w.id ASC');
            $stmt->execute([$user['id']]);
            $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
        }

        $items = [];
        foreach ($rows as $r) {
            if (!$isParent) {
                $items[] = [
                    'id' => (int) $r['id'],
                    'childId' => (int) $r['child_id'],
                    'seriesCatalogId' => $r['series_catalog_id'] !== null ? (int) $r['series_catalog_id'] : null,
                    'characterCatalogId' => $r['character_catalog_id'] !== null ? (int) $r['character_catalog_id'] : null,
                    'title' => (string) $r['title'],
                    'imageUrl' => $r['image_url'] !== null ? (string) $r['image_url'] : null,
                    'childNotes' => $r['child_notes'] !== null ? (string) $r['child_notes'] : null,
                ];
            } else {
                $items[] = [
                    'id' => (int) $r['id'],
                    'childId' => (int) $r['child_id'],
                    'childDisplayName' => (string) $r['child_display_name'],
                    'childAvatarColor' => (string) $r['child_avatar_color'],
                    'seriesCatalogId' => $r['series_catalog_id'] !== null ? (int) $r['series_catalog_id'] : null,
                    'characterCatalogId' => $r['character_catalog_id'] !== null ? (int) $r['character_catalog_id'] : null,
                    'title' => (string) $r['title'],
                    'imageUrl' => $r['image_url'] !== null ? (string) $r['image_url'] : null,
                    'childNotes' => $r['child_notes'] !== null ? (string) $r['child_notes'] : null,
                    'isParentSecret' => (bool) $r['is_parent_secret'],
                    'giftStatus' => (string) $r['gift_status'],
                    'handledByParentId' => $r['handled_by_parent_id'] !== null ? (int) $r['handled_by_parent_id'] : null,
                    'estimatedPrice' => $r['estimated_price'] !== null ? (float) $r['estimated_price'] : null,
                    'merchantUrl' => $r['merchant_url'] !== null ? (string) $r['merchant_url'] : null,
                    'parentNotes' => $r['parent_notes'] !== null ? (string) $r['parent_notes'] : null,
                ];
            }
        }

        Response::json(['items' => $items]);
    }

    public static function createWishlist(Request $req): never
    {
        $user = Session::requireAuth($req);
        $pdo = Database::require();
        $isParent = $user['role'] === 'PARENT';

        $body = $req->json();
        if (!is_array($body)) {
            throw new HttpException('Données invalides', 400);
        }

        $title = isset($body['title']) && is_string($body['title']) ? trim($body['title']) : '';
        if ($title === '' || mb_strlen($title) > 255) {
            throw new HttpException('Données invalides', 400);
        }

        $targetChildId = $user['id'];
        if ($isParent && isset($body['childId']) && $body['childId'] !== null) {
            if (!is_int($body['childId']) || $body['childId'] <= 0) {
                throw new HttpException('Données invalides', 400);
            }
            $targetChildId = $body['childId'];
        }

        $seriesCatalogId = null;
        if (isset($body['seriesCatalogId']) && $body['seriesCatalogId'] !== null) {
            if (!is_int($body['seriesCatalogId']) || $body['seriesCatalogId'] <= 0) {
                throw new HttpException('Données invalides', 400);
            }
            $seriesCatalogId = $body['seriesCatalogId'];
        }

        $characterCatalogId = null;
        if (isset($body['characterCatalogId']) && $body['characterCatalogId'] !== null) {
            if (!is_int($body['characterCatalogId']) || $body['characterCatalogId'] <= 0) {
                throw new HttpException('Données invalides', 400);
            }
            $characterCatalogId = $body['characterCatalogId'];
        }

        $imageUrl = Validation::optionalSafeHttpUrl($body['imageUrl'] ?? null);
        $merchantUrl = $isParent ? Validation::optionalSafeHttpUrl($body['merchantUrl'] ?? null) : null;

        $childNotes = null;
        if (isset($body['childNotes']) && $body['childNotes'] !== null) {
            if (!is_string($body['childNotes']) || mb_strlen($body['childNotes']) > 1000) {
                throw new HttpException('Données invalides', 400);
            }
            $childNotes = $body['childNotes'];
        }

        $parentNotes = null;
        if ($isParent && isset($body['parentNotes']) && $body['parentNotes'] !== null) {
            if (!is_string($body['parentNotes']) || mb_strlen($body['parentNotes']) > 1000) {
                throw new HttpException('Données invalides', 400);
            }
            $parentNotes = $body['parentNotes'];
        }

        $estimatedPrice = null;
        if ($isParent && isset($body['estimatedPrice']) && $body['estimatedPrice'] !== null) {
            if ((!is_int($body['estimatedPrice']) && !is_float($body['estimatedPrice'])) || $body['estimatedPrice'] < 0 || $body['estimatedPrice'] > 100000) {
                throw new HttpException('Données invalides', 400);
            }
            $estimatedPrice = (float) $body['estimatedPrice'];
        }

        $isParentSecret = $isParent && !empty($body['isParentSecret']);

        $ins = $pdo->prepare("
            INSERT INTO wishlist_items (
                child_id, series_catalog_id, character_catalog_id, title, image_url,
                child_notes, is_parent_secret, gift_status, handled_by_parent_id,
                estimated_price, merchant_url, parent_notes
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 'IDEA', ?, ?, ?, ?)
        ");
        $ins->execute([
            $targetChildId,
            $seriesCatalogId,
            $characterCatalogId,
            $title,
            $imageUrl,
            $childNotes,
            $isParentSecret ? 1 : 0,
            $isParent ? $user['id'] : null,
            $estimatedPrice,
            $merchantUrl,
            $parentNotes,
        ]);

        Response::json(['id' => (int) $pdo->lastInsertId()], 201);
    }

    public static function updateWishlist(Request $req): never
    {
        $user = Session::requireAuth($req);
        $pdo = Database::require();
        $isParent = $user['role'] === 'PARENT';

        $id = $req->paramInt('id');
        $stmt = $pdo->prepare('SELECT * FROM wishlist_items WHERE id = ? LIMIT 1');
        $stmt->execute([$id]);
        $existing = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!is_array($existing)) {
            throw new HttpException('Article introuvable', 404);
        }
        if (!$isParent && ((int) $existing['child_id'] !== $user['id'] || !empty($existing['is_parent_secret']))) {
            throw new HttpException('Modification non autorisée', 403);
        }

        $body = $req->json();
        if (!is_array($body)) {
            throw new HttpException('Données invalides', 400);
        }

        $sets = [];
        $params = [];

        if (array_key_exists('title', $body) && $body['title'] !== null) {
            if (!is_string($body['title'])) {
                throw new HttpException('Données invalides', 400);
            }
            $t = trim($body['title']);
            if ($t === '' || mb_strlen($t) > 255) {
                throw new HttpException('Données invalides', 400);
            }
            $sets[] = 'title = ?';
            $params[] = $t;
        }

        if (array_key_exists('childNotes', $body)) {
            if ($body['childNotes'] !== null && (!is_string($body['childNotes']) || mb_strlen($body['childNotes']) > 1000)) {
                throw new HttpException('Données invalides', 400);
            }
            $sets[] = 'child_notes = ?';
            $params[] = $body['childNotes'];
        }

        if ($isParent) {
            if (array_key_exists('giftStatus', $body) && $body['giftStatus'] !== null) {
                if (!is_string($body['giftStatus']) || !in_array($body['giftStatus'], ['IDEA', 'SPOTTED', 'BOUGHT', 'GIFTED'], true)) {
                    throw new HttpException('Données invalides', 400);
                }
                $sets[] = 'gift_status = ?';
                $params[] = $body['giftStatus'];
            }

            if (array_key_exists('handledByParentId', $body)) {
                if ($body['handledByParentId'] !== null && (!is_int($body['handledByParentId']) || $body['handledByParentId'] <= 0)) {
                    throw new HttpException('Données invalides', 400);
                }
                $sets[] = 'handled_by_parent_id = ?';
                $params[] = $body['handledByParentId'];
            }

            if (array_key_exists('estimatedPrice', $body)) {
                if (
                    $body['estimatedPrice'] !== null &&
                    ((!is_int($body['estimatedPrice']) && !is_float($body['estimatedPrice'])) ||
                        $body['estimatedPrice'] < 0 ||
                        $body['estimatedPrice'] > 100000)
                ) {
                    throw new HttpException('Données invalides', 400);
                }
                $sets[] = 'estimated_price = ?';
                $params[] = $body['estimatedPrice'] !== null ? (float) $body['estimatedPrice'] : null;
            }

            if (array_key_exists('merchantUrl', $body)) {
                $sets[] = 'merchant_url = ?';
                $params[] = Validation::optionalSafeHttpUrl($body['merchantUrl']);
            }

            if (array_key_exists('parentNotes', $body)) {
                if ($body['parentNotes'] !== null && (!is_string($body['parentNotes']) || mb_strlen($body['parentNotes']) > 1000)) {
                    throw new HttpException('Données invalides', 400);
                }
                $sets[] = 'parent_notes = ?';
                $params[] = $body['parentNotes'];
            }
        }

        if (count($sets) > 0) {
            $params[] = $id;
            $up = $pdo->prepare('UPDATE wishlist_items SET ' . implode(', ', $sets) . ' WHERE id = ?');
            $up->execute($params);
        }

        Response::json(['ok' => true]);
    }

    public static function deleteWishlist(Request $req): never
    {
        $user = Session::requireAuth($req);
        $pdo = Database::require();
        $isParent = $user['role'] === 'PARENT';

        $id = $req->paramInt('id');
        $stmt = $pdo->prepare('SELECT * FROM wishlist_items WHERE id = ? LIMIT 1');
        $stmt->execute([$id]);
        $existing = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!is_array($existing)) {
            throw new HttpException('Article introuvable', 404);
        }
        if (!$isParent && ((int) $existing['child_id'] !== $user['id'] || !empty($existing['is_parent_secret']))) {
            throw new HttpException('Suppression non autorisée', 403);
        }

        $del = $pdo->prepare('DELETE FROM wishlist_items WHERE id = ?');
        $del->execute([$id]);

        Response::json(['ok' => true]);
    }
}

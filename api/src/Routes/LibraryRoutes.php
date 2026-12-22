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

final class LibraryRoutes
{
    public static function register(Router $router): void
    {
        $router->get('/api/library/children', [self::class, 'listChildren']);
        $router->get('/api/library/all', [self::class, 'listAll']);
        $router->post('/api/library/series/batch-location', [self::class, 'batchLocation']);
        $router->post('/api/library/series', [self::class, 'addSeries']);
        $router->get('/api/library/series/:childSeriesId', [self::class, 'getSeriesDetail']);
        $router->patch('/api/library/series/:childSeriesId', [self::class, 'updateSeries']);
        $router->delete('/api/library/series/:childSeriesId', [self::class, 'deleteSeries']);
        $router->post('/api/library/series/:childSeriesId/batch-owned', [self::class, 'batchOwned']);
        $router->post('/api/library/series/:childSeriesId/toggle-volume', [self::class, 'toggleVolume']);
        $router->post('/api/library/series/:childSeriesId/volumes', [self::class, 'createVolume']);
        $router->patch('/api/library/volumes/:volumeId', [self::class, 'updateVolume']);
        $router->get('/api/library/:childId', [self::class, 'listChildLibrary']);
    }

    public static function listChildren(Request $req): never
    {
        $user = Session::requireAuth($req);
        $pdo = Database::require();

        $rows = $pdo->query("
            SELECT id, username, display_name, role, avatar_color
            FROM users
            WHERE role = 'CHILD'
            ORDER BY display_name ASC
        ")->fetchAll(PDO::FETCH_ASSOC);

        $children = [];
        foreach ($rows as $r) {
            $id = (int) $r['id'];
            $children[] = [
                'id' => $id,
                'username' => (string) $r['username'],
                'displayName' => (string) $r['display_name'],
                'role' => (string) $r['role'],
                'avatarColor' => (string) $r['avatar_color'],
                'isOwn' => $id === $user['id'],
                'canEdit' => $user['role'] === 'PARENT' || $id === $user['id'],
            ];
        }

        Response::json(['children' => $children]);
    }

    public static function listAll(Request $req): never
    {
        Session::requireParent($req);
        $pdo = Database::require();

        $seriesRows = $pdo->query('
            SELECT
                cs.id,
                cs.child_id,
                u.display_name AS child_display_name,
                u.avatar_color AS child_avatar_color,
                cs.series_catalog_id,
                cs.tracked_edition,
                cs.total_volumes_edition_fr,
                cs.last_read_volume,
                cs.tracking_status,
                cs.location,
                cs.rating,
                cs.review,
                cs.custom_title_fr,
                sc.title_fr AS catalog_title_fr,
                sc.title_original,
                sc.cover_url,
                sc.status_fr,
                sc.publisher_fr
            FROM child_series cs
            INNER JOIN series_catalog sc ON cs.series_catalog_id = sc.id
            INNER JOIN users u ON cs.child_id = u.id
            ORDER BY sc.title_fr ASC, u.display_name ASC
        ')->fetchAll(PDO::FETCH_ASSOC);

        Response::json([
            'canEdit' => true,
            'series' => self::hydrateSeriesList($pdo, $seriesRows, true),
        ]);
    }

    public static function listChildLibrary(Request $req): never
    {
        $user = Session::requireAuth($req);
        $pdo = Database::require();

        $childId = $req->paramInt('childId');
        if ($childId <= 0) {
            throw new HttpException('Identifiant enfant invalide', 400);
        }

        $canEdit = $user['role'] === 'PARENT' || $user['id'] === $childId;

        $stmt = $pdo->prepare('
            SELECT
                cs.id,
                cs.child_id,
                cs.series_catalog_id,
                cs.tracked_edition,
                cs.total_volumes_edition_fr,
                cs.last_read_volume,
                cs.tracking_status,
                cs.location,
                cs.rating,
                cs.review,
                cs.custom_title_fr,
                sc.title_fr AS catalog_title_fr,
                sc.title_original,
                sc.cover_url,
                sc.status_fr,
                sc.publisher_fr
            FROM child_series cs
            INNER JOIN series_catalog sc ON cs.series_catalog_id = sc.id
            WHERE cs.child_id = ?
            ORDER BY sc.title_fr ASC
        ');
        $stmt->execute([$childId]);
        $seriesRows = $stmt->fetchAll(PDO::FETCH_ASSOC);

        Response::json([
            'canEdit' => $canEdit,
            'series' => self::hydrateSeriesList($pdo, $seriesRows, false),
        ]);
    }

    /**
     * @param array<int, array<string, mixed>> $seriesRows
     * @return array<int, array<string, mixed>>
     */
    private static function hydrateSeriesList(PDO $pdo, array $seriesRows, bool $includeChildMeta): array
    {
        if (count($seriesRows) === 0) {
            return [];
        }

        $ids = array_map(static fn(array $s): int => (int) $s['id'], $seriesRows);
        $placeholders = implode(',', array_fill(0, count($ids), '?'));
        $volStmt = $pdo->prepare("SELECT * FROM volumes WHERE child_series_id IN ($placeholders)");
        $volStmt->execute($ids);

        $volumesBySeries = [];
        foreach ($volStmt->fetchAll(PDO::FETCH_ASSOC) as $v) {
            $volumesBySeries[(int) $v['child_series_id']][] = $v;
        }

        $items = [];
        foreach ($seriesRows as $s) {
            $id = (int) $s['id'];
            $sVols = $volumesBySeries[$id] ?? [];
            $totalEd = (int) $s['total_volumes_edition_fr'];
            $stats = Validation::computeCollectionStats($sVols, $totalEd);

            $spinoffCount = 0;
            foreach ($sVols as $v) {
                if ($v['category'] !== 'MAIN' && $v['status'] !== 'MISSING') {
                    $spinoffCount++;
                }
            }

            $customTitle = $s['custom_title_fr'] !== null && $s['custom_title_fr'] !== ''
                ? (string) $s['custom_title_fr']
                : null;
            $catalogTitle = (string) $s['catalog_title_fr'];

            $item = [
                'id' => $id,
                'childId' => (int) $s['child_id'],
                'seriesCatalogId' => (int) $s['series_catalog_id'],
                'trackedEdition' => (string) $s['tracked_edition'],
                'totalVolumesEditionFr' => $totalEd,
                'lastReadVolume' => (int) $s['last_read_volume'],
                'trackingStatus' => (string) $s['tracking_status'],
                'location' => (string) $s['location'],
                'rating' => $s['rating'] !== null ? (int) $s['rating'] : null,
                'review' => $s['review'] !== null ? (string) $s['review'] : null,
                'customTitleFr' => $s['custom_title_fr'] !== null ? (string) $s['custom_title_fr'] : null,
                'catalogTitleFr' => $catalogTitle,
                'titleFr' => $customTitle ?? $catalogTitle,
                'titleOriginal' => $s['title_original'] !== null ? (string) $s['title_original'] : null,
                'coverUrl' => $s['cover_url'] !== null ? (string) $s['cover_url'] : null,
                'statusFr' => (string) $s['status_fr'],
                'publisherFr' => $s['publisher_fr'] !== null ? (string) $s['publisher_fr'] : null,
                'ownedCount' => $stats['ownedCount'],
                'maxOwned' => $stats['maxOwned'],
                'nextToBuy' => $stats['nextToBuy'],
                'spinoffCount' => $spinoffCount,
            ];

            if ($includeChildMeta) {
                $item['childDisplayName'] = (string) ($s['child_display_name'] ?? '');
                $item['childAvatarColor'] = (string) ($s['child_avatar_color'] ?? '#6366f1');
            }

            $items[] = $item;
        }

        return $items;
    }

    public static function addSeries(Request $req): never
    {
        $user = Session::requireAuth($req);
        $pdo = Database::require();

        $body = $req->json();
        if (!is_array($body)) {
            throw new HttpException('Données invalides', 400);
        }

        $childId = isset($body['childId']) && is_int($body['childId']) ? $body['childId'] : 0;
        if ($childId <= 0) {
            throw new HttpException('Données invalides', 400);
        }
        if ($user['role'] === 'CHILD' && $childId !== $user['id']) {
            throw new HttpException('Vous ne pouvez ajouter des séries que dans votre bibliothèque', 403);
        }

        $anilistId = null;
        if (isset($body['anilistId']) && $body['anilistId'] !== null) {
            if (!is_int($body['anilistId']) || $body['anilistId'] <= 0) {
                throw new HttpException('Données invalides', 400);
            }
            $anilistId = $body['anilistId'];
        }

        $titleFrInput = isset($body['titleFr']) && is_string($body['titleFr']) ? trim($body['titleFr']) : null;
        if ($titleFrInput !== null && ($titleFrInput === '' || mb_strlen($titleFrInput) > 255)) {
            throw new HttpException('Données invalides', 400);
        }

        $titleOriginal = isset($body['titleOriginal']) && is_string($body['titleOriginal'])
            ? (trim($body['titleOriginal']) !== '' ? mb_substr(trim($body['titleOriginal']), 0, 255) : null)
            : null;
        $synopsis = isset($body['synopsis']) && is_string($body['synopsis']) ? $body['synopsis'] : null;
        $coverUrl = Validation::optionalSafeHttpUrl($body['coverUrl'] ?? null);

        $statusFrInput = isset($body['statusFr']) && is_string($body['statusFr']) ? $body['statusFr'] : null;
        if ($statusFrInput !== null && !in_array($statusFrInput, ['ONGOING', 'FINISHED'], true)) {
            throw new HttpException('Données invalides', 400);
        }

        $publisherFr = isset($body['publisherFr']) && is_string($body['publisherFr'])
            ? (trim($body['publisherFr']) !== '' ? mb_substr(trim($body['publisherFr']), 0, 120) : null)
            : null;

        $trackedEdition = isset($body['trackedEdition']) && is_string($body['trackedEdition'])
            ? $body['trackedEdition']
            : 'CLASSIC';
        if (!in_array($trackedEdition, ['CLASSIC', 'PERFECT', 'DOUBLE', 'COLOSSAL'], true)) {
            throw new HttpException('Données invalides', 400);
        }

        $totalVolumesEditionFr = isset($body['totalVolumesEditionFr']) && is_int($body['totalVolumesEditionFr'])
            ? $body['totalVolumesEditionFr']
            : 0;
        $ownedUpTo = isset($body['ownedUpTo']) && is_int($body['ownedUpTo']) ? $body['ownedUpTo'] : 0;
        if ($totalVolumesEditionFr < 0 || $totalVolumesEditionFr > 500 || $ownedUpTo < 0 || $ownedUpTo > 500) {
            throw new HttpException('Données invalides', 400);
        }

        $location = isset($body['location']) && is_string($body['location']) ? $body['location'] : 'PAPA';
        if (!in_array($location, ['PAPA', 'MAMAN', 'SHARED'], true)) {
            throw new HttpException('Données invalides', 400);
        }

        $catalogId = null;

        if ($anilistId !== null) {
            $ex = $pdo->prepare('SELECT id FROM series_catalog WHERE anilist_id = ? LIMIT 1');
            $ex->execute([$anilistId]);
            $foundId = $ex->fetchColumn();

            if ($foundId !== false) {
                $catalogId = (int) $foundId;
            } else {
                $media = null;
                try {
                    $media = AniListService::getMangaById($anilistId);
                } catch (\Throwable) {
                    $media = null;
                }

                $finalTitleFr = ($titleFrInput !== null && $titleFrInput !== '')
                    ? $titleFrInput
                    : ($media['titleFr'] ?? null);
                if (!is_string($finalTitleFr) || $finalTitleFr === '') {
                    throw new HttpException('Titre de la série requis', 400);
                }

                $insCat = $pdo->prepare('
                    INSERT INTO series_catalog (anilist_id, title_fr, title_original, synopsis, cover_url, status_fr, publisher_fr)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                ');
                $insCat->execute([
                    $anilistId,
                    mb_substr($finalTitleFr, 0, 255),
                    $titleOriginal ?? ($media['titleOriginal'] ?? null),
                    $synopsis ?? ($media['synopsis'] ?? null),
                    $coverUrl ?? ($media['coverUrl'] ?? null),
                    $statusFrInput ?? ($media['statusFr'] ?? 'ONGOING'),
                    $publisherFr,
                ]);
                $catalogId = (int) $pdo->lastInsertId();

                $chars = $media['characters'] ?? [];
                if (is_array($chars) && count($chars) > 0) {
                    $insChar = $pdo->prepare('
                        INSERT INTO characters_catalog (series_catalog_id, anilist_char_id, name, image_url)
                        VALUES (?, ?, ?, ?)
                    ');
                    foreach ($chars as $ch) {
                        $insChar->execute([
                            $catalogId,
                            (int) $ch['anilistCharId'],
                            mb_substr((string) $ch['name'], 0, 160),
                            $ch['imageUrl'] !== null ? mb_substr((string) $ch['imageUrl'], 0, 512) : null,
                        ]);
                    }
                }
            }
        } else {
            if ($titleFrInput === null || $titleFrInput === '') {
                throw new HttpException('Le titre français est requis', 400);
            }
            $insCat = $pdo->prepare('
                INSERT INTO series_catalog (anilist_id, title_fr, title_original, synopsis, cover_url, status_fr, publisher_fr)
                VALUES (NULL, ?, ?, ?, ?, ?, ?)
            ');
            $insCat->execute([
                $titleFrInput,
                $titleOriginal,
                $synopsis,
                $coverUrl,
                $statusFrInput ?? 'ONGOING',
                $publisherFr,
            ]);
            $catalogId = (int) $pdo->lastInsertId();
        }

        $dup = $pdo->prepare('SELECT id FROM child_series WHERE child_id = ? AND series_catalog_id = ? LIMIT 1');
        $dup->execute([$childId, $catalogId]);
        if ($dup->fetchColumn() !== false) {
            throw new HttpException('Cette série est déjà dans cette bibliothèque', 409);
        }

        $insCs = $pdo->prepare("
            INSERT INTO child_series (
                child_id, series_catalog_id, tracked_edition, total_volumes_edition_fr,
                last_read_volume, tracking_status, location
            ) VALUES (?, ?, ?, ?, 0, 'ACTIVE', ?)
        ");
        $insCs->execute([$childId, $catalogId, $trackedEdition, $totalVolumesEditionFr, $location]);
        $childSeriesId = (int) $pdo->lastInsertId();

        if ($ownedUpTo > 0) {
            $editionVariant = match ($trackedEdition) {
                'PERFECT' => 'PERFECT',
                'DOUBLE' => 'DOUBLE',
                default => 'CLASSIC',
            };
            $insVol = $pdo->prepare("
                INSERT INTO volumes (child_series_id, category, volume_number, edition_variant, status)
                VALUES (?, 'MAIN', ?, ?, 'OWNED')
            ");
            $pdo->beginTransaction();
            try {
                for ($n = 1; $n <= $ownedUpTo; $n++) {
                    $insVol->execute([$childSeriesId, $n, $editionVariant]);
                }
                $pdo->commit();
            } catch (\Throwable $e) {
                $pdo->rollBack();
                throw $e;
            }
        }

        Response::json(['id' => $childSeriesId], 201);
    }

    public static function getSeriesDetail(Request $req): never
    {
        $user = Session::requireAuth($req);
        $pdo = Database::require();

        $childSeriesId = $req->paramInt('childSeriesId');
        if ($childSeriesId <= 0) {
            throw new HttpException('Identifiant invalide', 400);
        }

        $stmt = $pdo->prepare('
            SELECT
                cs.id,
                cs.child_id,
                cs.series_catalog_id,
                cs.tracked_edition,
                cs.total_volumes_edition_fr,
                cs.last_read_volume,
                cs.tracking_status,
                cs.location,
                cs.rating,
                cs.review,
                cs.custom_title_fr,
                sc.title_fr AS catalog_title_fr,
                sc.title_original,
                sc.synopsis,
                sc.cover_url,
                sc.status_fr,
                sc.publisher_fr
            FROM child_series cs
            INNER JOIN series_catalog sc ON cs.series_catalog_id = sc.id
            WHERE cs.id = ?
            LIMIT 1
        ');
        $stmt->execute([$childSeriesId]);
        $s = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!is_array($s)) {
            throw new HttpException('Série introuvable', 404);
        }

        $childId = (int) $s['child_id'];
        $isParent = $user['role'] === 'PARENT';
        $canEdit = $isParent || $user['id'] === $childId;

        $volStmt = $pdo->prepare('
            SELECT * FROM volumes
            WHERE child_series_id = ?
            ORDER BY category ASC, volume_number ASC
        ');
        $volStmt->execute([$childSeriesId]);
        $seriesVolumes = $volStmt->fetchAll(PDO::FETCH_ASSOC);

        $totalEd = (int) $s['total_volumes_edition_fr'];
        $stats = Validation::computeCollectionStats($seriesVolumes, $totalEd);
        $safeVolumes = array_map(
            static fn(array $v): array => Validation::formatVolume($v, $isParent),
            $seriesVolumes
        );

        $customTitle = $s['custom_title_fr'] !== null && $s['custom_title_fr'] !== ''
            ? (string) $s['custom_title_fr']
            : null;
        $catalogTitle = (string) $s['catalog_title_fr'];

        Response::json([
            'canEdit' => $canEdit,
            'series' => [
                'id' => (int) $s['id'],
                'childId' => $childId,
                'seriesCatalogId' => (int) $s['series_catalog_id'],
                'trackedEdition' => (string) $s['tracked_edition'],
                'totalVolumesEditionFr' => $totalEd,
                'lastReadVolume' => (int) $s['last_read_volume'],
                'trackingStatus' => (string) $s['tracking_status'],
                'location' => (string) $s['location'],
                'rating' => $s['rating'] !== null ? (int) $s['rating'] : null,
                'review' => $s['review'] !== null ? (string) $s['review'] : null,
                'customTitleFr' => $s['custom_title_fr'] !== null ? (string) $s['custom_title_fr'] : null,
                'catalogTitleFr' => $catalogTitle,
                'titleFr' => $customTitle ?? $catalogTitle,
                'titleOriginal' => $s['title_original'] !== null ? (string) $s['title_original'] : null,
                'synopsis' => $s['synopsis'] !== null ? (string) $s['synopsis'] : null,
                'coverUrl' => $s['cover_url'] !== null ? (string) $s['cover_url'] : null,
                'statusFr' => (string) $s['status_fr'],
                'publisherFr' => $s['publisher_fr'] !== null ? (string) $s['publisher_fr'] : null,
                'ownedCount' => $stats['ownedCount'],
                'maxOwned' => $stats['maxOwned'],
                'nextToBuy' => $stats['nextToBuy'],
            ],
            'volumes' => $safeVolumes,
        ]);
    }

    public static function batchLocation(Request $req): never
    {
        $user = Session::requireAuth($req);
        $pdo = Database::require();

        $body = $req->json();
        if (
            !is_array($body) ||
            !isset($body['childSeriesIds']) ||
            !is_array($body['childSeriesIds']) ||
            count($body['childSeriesIds']) < 1 ||
            count($body['childSeriesIds']) > 200 ||
            !isset($body['location']) ||
            !is_string($body['location']) ||
            !in_array($body['location'], ['PAPA', 'MAMAN', 'SHARED'], true)
        ) {
            throw new HttpException('Données invalides', 400);
        }

        $ids = [];
        foreach ($body['childSeriesIds'] as $rawId) {
            if (!is_int($rawId) || $rawId <= 0) {
                throw new HttpException('Données invalides', 400);
            }
            $ids[] = $rawId;
        }

        $placeholders = implode(',', array_fill(0, count($ids), '?'));
        $stmt = $pdo->prepare("SELECT id, child_id FROM child_series WHERE id IN ($placeholders)");
        $stmt->execute($ids);

        $allowedIds = [];
        foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
            if ($user['role'] === 'PARENT' || (int) $row['child_id'] === $user['id']) {
                $allowedIds[] = (int) $row['id'];
            }
        }

        if (count($allowedIds) === 0) {
            throw new HttpException('Aucune série autorisée', 403);
        }

        $updPlaceholders = implode(',', array_fill(0, count($allowedIds), '?'));
        $up = $pdo->prepare("UPDATE child_series SET location = ? WHERE id IN ($updPlaceholders)");
        $up->execute(array_merge([$body['location']], $allowedIds));

        Response::json([
            'ok' => true,
            'updated' => count($allowedIds),
        ]);
    }

    public static function updateSeries(Request $req): never
    {
        $user = Session::requireAuth($req);
        $pdo = Database::require();

        $childSeriesId = $req->paramInt('childSeriesId');
        if ($childSeriesId <= 0) {
            throw new HttpException('Identifiant invalide', 400);
        }

        $stmt = $pdo->prepare('SELECT * FROM child_series WHERE id = ? LIMIT 1');
        $stmt->execute([$childSeriesId]);
        $existing = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!is_array($existing)) {
            throw new HttpException('Série introuvable', 404);
        }
        if ($user['role'] === 'CHILD' && (int) $existing['child_id'] !== $user['id']) {
            throw new HttpException('Modification non autorisée', 403);
        }

        $body = $req->json();
        if (!is_array($body)) {
            throw new HttpException('Données invalides', 400);
        }

        $sets = [];
        $params = [];
        $lastReadVolumeUpdated = null;

        if (array_key_exists('customTitleFr', $body)) {
            if ($body['customTitleFr'] !== null && !is_string($body['customTitleFr'])) {
                throw new HttpException('Données invalides', 400);
            }
            $val = is_string($body['customTitleFr']) ? trim($body['customTitleFr']) : null;
            if ($val !== null && mb_strlen($val) > 255) {
                throw new HttpException('Données invalides', 400);
            }
            $sets[] = 'custom_title_fr = ?';
            $params[] = ($val !== null && $val !== '') ? $val : null;
        }

        if (array_key_exists('trackedEdition', $body) && $body['trackedEdition'] !== null) {
            if (!is_string($body['trackedEdition']) || !in_array($body['trackedEdition'], ['CLASSIC', 'PERFECT', 'DOUBLE', 'COLOSSAL'], true)) {
                throw new HttpException('Données invalides', 400);
            }
            $sets[] = 'tracked_edition = ?';
            $params[] = $body['trackedEdition'];
        }

        if (array_key_exists('totalVolumesEditionFr', $body) && $body['totalVolumesEditionFr'] !== null) {
            if (!is_int($body['totalVolumesEditionFr']) || $body['totalVolumesEditionFr'] < 0 || $body['totalVolumesEditionFr'] > 500) {
                throw new HttpException('Données invalides', 400);
            }
            $sets[] = 'total_volumes_edition_fr = ?';
            $params[] = $body['totalVolumesEditionFr'];
        }

        if (array_key_exists('lastReadVolume', $body) && $body['lastReadVolume'] !== null) {
            if (!is_int($body['lastReadVolume']) || $body['lastReadVolume'] < 0 || $body['lastReadVolume'] > 500) {
                throw new HttpException('Données invalides', 400);
            }
            $sets[] = 'last_read_volume = ?';
            $params[] = $body['lastReadVolume'];
            $lastReadVolumeUpdated = $body['lastReadVolume'];
        }

        if (array_key_exists('trackingStatus', $body) && $body['trackingStatus'] !== null) {
            if (!is_string($body['trackingStatus']) || !in_array($body['trackingStatus'], ['ACTIVE', 'PAUSED', 'COMPLETED'], true)) {
                throw new HttpException('Données invalides', 400);
            }
            $sets[] = 'tracking_status = ?';
            $params[] = $body['trackingStatus'];
        }

        if (array_key_exists('location', $body) && $body['location'] !== null) {
            if (!is_string($body['location']) || !in_array($body['location'], ['PAPA', 'MAMAN', 'SHARED'], true)) {
                throw new HttpException('Données invalides', 400);
            }
            $sets[] = 'location = ?';
            $params[] = $body['location'];
        }

        if (array_key_exists('rating', $body)) {
            if ($body['rating'] !== null && (!is_int($body['rating']) || $body['rating'] < 1 || $body['rating'] > 5)) {
                throw new HttpException('Données invalides', 400);
            }
            $sets[] = 'rating = ?';
            $params[] = $body['rating'];
        }

        if (array_key_exists('review', $body)) {
            if ($body['review'] !== null && !is_string($body['review'])) {
                throw new HttpException('Données invalides', 400);
            }
            $rev = is_string($body['review']) ? trim($body['review']) : null;
            if ($rev !== null && mb_strlen($rev) > 2000) {
                throw new HttpException('Données invalides', 400);
            }
            $sets[] = 'review = ?';
            $params[] = ($rev !== null && $rev !== '') ? $rev : null;
        }

        if (count($sets) > 0) {
            $params[] = $childSeriesId;
            $up = $pdo->prepare('UPDATE child_series SET ' . implode(', ', $sets) . ' WHERE id = ?');
            $up->execute($params);
        }

        if ($lastReadVolumeUpdated !== null) {
            $sync = $pdo->prepare("
                UPDATE volumes
                SET is_read = IF(volume_number <= ?, 1, 0)
                WHERE child_series_id = ? AND category = 'MAIN'
            ");
            $sync->execute([$lastReadVolumeUpdated, $childSeriesId]);
        }

        Response::json(['ok' => true]);
    }

    public static function deleteSeries(Request $req): never
    {
        $user = Session::requireAuth($req);
        $pdo = Database::require();

        $childSeriesId = $req->paramInt('childSeriesId');
        if ($childSeriesId <= 0) {
            throw new HttpException('Identifiant invalide', 400);
        }

        $stmt = $pdo->prepare('SELECT child_id FROM child_series WHERE id = ? LIMIT 1');
        $stmt->execute([$childSeriesId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!is_array($row)) {
            throw new HttpException('Série introuvable', 404);
        }
        if ($user['role'] === 'CHILD' && (int) $row['child_id'] !== $user['id']) {
            throw new HttpException('Suppression non autorisée', 403);
        }

        $del = $pdo->prepare('DELETE FROM child_series WHERE id = ?');
        $del->execute([$childSeriesId]);

        Response::json(['ok' => true]);
    }

    public static function batchOwned(Request $req): never
    {
        $user = Session::requireAuth($req);
        $pdo = Database::require();

        $childSeriesId = $req->paramInt('childSeriesId');
        $stmt = $pdo->prepare('SELECT * FROM child_series WHERE id = ? LIMIT 1');
        $stmt->execute([$childSeriesId]);
        $cs = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!is_array($cs)) {
            throw new HttpException('Série introuvable', 404);
        }
        if ($user['role'] === 'CHILD' && (int) $cs['child_id'] !== $user['id']) {
            throw new HttpException('Modification non autorisée', 403);
        }

        $body = $req->json();
        $upTo = is_array($body) && isset($body['upTo']) && is_int($body['upTo']) ? $body['upTo'] : 0;
        if ($upTo < 1 || $upTo > 500) {
            throw new HttpException('Nombre de tomes invalide', 400);
        }

        $volStmt = $pdo->prepare("SELECT * FROM volumes WHERE child_series_id = ? AND category = 'MAIN'");
        $volStmt->execute([$childSeriesId]);
        $existingVols = $volStmt->fetchAll(PDO::FETCH_ASSOC);

        $covered = [];
        $missingIdsToOwn = [];

        foreach ($existingVols as $v) {
            $volNum = (int) $v['volume_number'];
            $end = ($v['volume_number_end'] !== null && (int) $v['volume_number_end'] >= $volNum)
                ? (int) $v['volume_number_end']
                : $volNum;

            if ($v['status'] === 'MISSING' && $volNum <= $upTo) {
                $missingIdsToOwn[] = (int) $v['id'];
            }
            for ($n = $volNum; $n <= $end; $n++) {
                $covered[$n] = true;
            }
        }

        if (count($missingIdsToOwn) > 0) {
            $ph = implode(',', array_fill(0, count($missingIdsToOwn), '?'));
            $upVol = $pdo->prepare("UPDATE volumes SET status = 'OWNED' WHERE id IN ($ph)");
            $upVol->execute($missingIdsToOwn);
        }

        $editionVariant = match ((string) $cs['tracked_edition']) {
            'PERFECT' => 'PERFECT',
            'DOUBLE' => 'DOUBLE',
            default => 'CLASSIC',
        };

        $added = 0;
        $ins = $pdo->prepare("
            INSERT INTO volumes (child_series_id, category, volume_number, edition_variant, status)
            VALUES (?, 'MAIN', ?, ?, 'OWNED')
        ");

        $pdo->beginTransaction();
        try {
            for ($n = 1; $n <= $upTo; $n++) {
                if (!isset($covered[$n])) {
                    $ins->execute([$childSeriesId, $n, $editionVariant]);
                    $added++;
                }
            }
            $pdo->commit();
        } catch (\Throwable $e) {
            $pdo->rollBack();
            throw $e;
        }

        if ($upTo > (int) $cs['total_volumes_edition_fr']) {
            $upCs = $pdo->prepare('UPDATE child_series SET total_volumes_edition_fr = ? WHERE id = ?');
            $upCs->execute([$upTo, $childSeriesId]);
        }

        Response::json([
            'ok' => true,
            'added' => $added,
            'updated' => count($missingIdsToOwn),
        ]);
    }

    public static function toggleVolume(Request $req): never
    {
        $user = Session::requireAuth($req);
        $pdo = Database::require();

        $childSeriesId = $req->paramInt('childSeriesId');
        $stmt = $pdo->prepare('SELECT * FROM child_series WHERE id = ? LIMIT 1');
        $stmt->execute([$childSeriesId]);
        $cs = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!is_array($cs)) {
            throw new HttpException('Série introuvable', 404);
        }
        if ($user['role'] === 'CHILD' && (int) $cs['child_id'] !== $user['id']) {
            throw new HttpException('Modification non autorisée', 403);
        }

        $body = $req->json();
        $volumeNumber = is_array($body) && isset($body['volumeNumber']) && is_int($body['volumeNumber'])
            ? $body['volumeNumber']
            : -1;
        if ($volumeNumber < 0 || $volumeNumber > 500) {
            throw new HttpException('Numéro de tome invalide', 400);
        }

        $volStmt = $pdo->prepare("SELECT * FROM volumes WHERE child_series_id = ? AND category = 'MAIN'");
        $volStmt->execute([$childSeriesId]);
        $mainVols = $volStmt->fetchAll(PDO::FETCH_ASSOC);

        $covering = Validation::findCoveringVolume($mainVols, $volumeNumber);
        if ($covering !== null) {
            if ($covering['status'] === 'LOANED') {
                throw new HttpException('Ce tome est actuellement prêté', 409);
            }

            if ($covering['status'] === 'MISSING') {
                $nextStatus = 'OWNED';
                $nextIsRead = false;
            } elseif (empty($covering['is_read'])) {
                $nextStatus = 'OWNED';
                $nextIsRead = true;
            } else {
                $nextStatus = 'MISSING';
                $nextIsRead = false;
            }

            $up = $pdo->prepare('UPDATE volumes SET status = ?, is_read = ? WHERE id = ?');
            $up->execute([$nextStatus, $nextIsRead ? 1 : 0, (int) $covering['id']]);

            Response::json([
                'status' => $nextStatus,
                'isRead' => $nextIsRead,
                'volumeId' => (int) $covering['id'],
            ]);
        }

        $editionVariant = match ((string) $cs['tracked_edition']) {
            'PERFECT' => 'PERFECT',
            'DOUBLE' => 'DOUBLE',
            default => 'CLASSIC',
        };

        $ins = $pdo->prepare("
            INSERT INTO volumes (child_series_id, category, volume_number, edition_variant, status, is_read)
            VALUES (?, 'MAIN', ?, ?, 'OWNED', 0)
        ");
        $ins->execute([$childSeriesId, $volumeNumber, $editionVariant]);

        Response::json([
            'status' => 'OWNED',
            'isRead' => false,
            'volumeId' => (int) $pdo->lastInsertId(),
        ]);
    }

    public static function createVolume(Request $req): never
    {
        $user = Session::requireAuth($req);
        $pdo = Database::require();

        $childSeriesId = $req->paramInt('childSeriesId');
        $stmt = $pdo->prepare('SELECT * FROM child_series WHERE id = ? LIMIT 1');
        $stmt->execute([$childSeriesId]);
        $cs = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!is_array($cs)) {
            throw new HttpException('Série introuvable', 404);
        }
        if ($user['role'] === 'CHILD' && (int) $cs['child_id'] !== $user['id']) {
            throw new HttpException('Modification non autorisée', 403);
        }

        $body = $req->json();
        if (!is_array($body)) {
            throw new HttpException('Données invalides', 400);
        }

        $category = isset($body['category']) && is_string($body['category']) ? $body['category'] : 'MAIN';
        if (!in_array($category, ['MAIN', 'SPINOFF', 'GUIDEBOOK', 'NOVEL', 'BOXSET'], true)) {
            throw new HttpException('Données invalides', 400);
        }

        $volumeNumber = isset($body['volumeNumber']) && is_int($body['volumeNumber']) ? $body['volumeNumber'] : -1;
        if ($volumeNumber < 0 || $volumeNumber > 500) {
            throw new HttpException('Données invalides', 400);
        }

        $volumeNumberEnd = null;
        if (array_key_exists('volumeNumberEnd', $body) && $body['volumeNumberEnd'] !== null) {
            if (!is_int($body['volumeNumberEnd']) || $body['volumeNumberEnd'] < 0 || $body['volumeNumberEnd'] > 500) {
                throw new HttpException('Données invalides', 400);
            }
            $volumeNumberEnd = $body['volumeNumberEnd'];
        }

        $editionVariant = isset($body['editionVariant']) && is_string($body['editionVariant'])
            ? $body['editionVariant']
            : 'CLASSIC';
        if (!in_array($editionVariant, ['CLASSIC', 'COLLECTOR', 'PERFECT', 'DOUBLE'], true)) {
            throw new HttpException('Données invalides', 400);
        }

        $wantedAsCollector = isset($body['wantedAsCollector']) ? (bool) $body['wantedAsCollector'] : false;

        $customTitle = null;
        if (isset($body['customTitle']) && $body['customTitle'] !== null) {
            if (!is_string($body['customTitle'])) {
                throw new HttpException('Données invalides', 400);
            }
            $ct = trim($body['customTitle']);
            if (mb_strlen($ct) > 255) {
                throw new HttpException('Données invalides', 400);
            }
            $customTitle = $ct !== '' ? $ct : null;
        }

        $notes = null;
        if (isset($body['notes']) && $body['notes'] !== null) {
            if (!is_string($body['notes']) || mb_strlen($body['notes']) > 1000) {
                throw new HttpException('Données invalides', 400);
            }
            $notes = $body['notes'];
        }

        $status = isset($body['status']) && is_string($body['status']) ? $body['status'] : 'OWNED';
        if (!in_array($status, ['OWNED', 'MISSING', 'LOANED'], true)) {
            throw new HttpException('Données invalides', 400);
        }

        $ins = $pdo->prepare('
            INSERT INTO volumes (
                child_series_id, category, volume_number, volume_number_end,
                edition_variant, wanted_as_collector, custom_title, notes, status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ');
        $ins->execute([
            $childSeriesId,
            $category,
            $volumeNumber,
            $volumeNumberEnd,
            $editionVariant,
            $wantedAsCollector ? 1 : 0,
            $customTitle,
            $notes,
            $status,
        ]);

        Response::json(['id' => (int) $pdo->lastInsertId()], 201);
    }

    public static function updateVolume(Request $req): never
    {
        $user = Session::requireAuth($req);
        $pdo = Database::require();

        $volumeId = $req->paramInt('volumeId');
        if ($volumeId <= 0) {
            throw new HttpException('Identifiant invalide', 400);
        }

        $stmt = $pdo->prepare('
            SELECT v.id, cs.child_id
            FROM volumes v
            INNER JOIN child_series cs ON v.child_series_id = cs.id
            WHERE v.id = ?
            LIMIT 1
        ');
        $stmt->execute([$volumeId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!is_array($row)) {
            throw new HttpException('Tome introuvable', 404);
        }
        if ($user['role'] === 'CHILD' && (int) $row['child_id'] !== $user['id']) {
            throw new HttpException('Modification non autorisée', 403);
        }

        $body = $req->json();
        if (!is_array($body)) {
            throw new HttpException('Données invalides', 400);
        }

        $sets = [];
        $params = [];

        if (array_key_exists('status', $body) && $body['status'] !== null) {
            if (!is_string($body['status']) || !in_array($body['status'], ['OWNED', 'MISSING', 'LOANED'], true)) {
                throw new HttpException('Données invalides', 400);
            }
            $sets[] = 'status = ?';
            $params[] = $body['status'];
        }

        if (array_key_exists('isRead', $body) && $body['isRead'] !== null) {
            if (!is_bool($body['isRead'])) {
                throw new HttpException('Données invalides', 400);
            }
            $sets[] = 'is_read = ?';
            $params[] = $body['isRead'] ? 1 : 0;
        }

        if (array_key_exists('editionVariant', $body) && $body['editionVariant'] !== null) {
            if (!is_string($body['editionVariant']) || !in_array($body['editionVariant'], ['CLASSIC', 'COLLECTOR', 'PERFECT', 'DOUBLE'], true)) {
                throw new HttpException('Données invalides', 400);
            }
            $sets[] = 'edition_variant = ?';
            $params[] = $body['editionVariant'];
        }

        if (array_key_exists('wantedAsCollector', $body) && $body['wantedAsCollector'] !== null) {
            if (!is_bool($body['wantedAsCollector'])) {
                throw new HttpException('Données invalides', 400);
            }
            $sets[] = 'wanted_as_collector = ?';
            $params[] = $body['wantedAsCollector'] ? 1 : 0;
        }

        if (array_key_exists('volumeNumberEnd', $body)) {
            if (
                $body['volumeNumberEnd'] !== null &&
                (!is_int($body['volumeNumberEnd']) || $body['volumeNumberEnd'] < 0 || $body['volumeNumberEnd'] > 500)
            ) {
                throw new HttpException('Données invalides', 400);
            }
            $sets[] = 'volume_number_end = ?';
            $params[] = $body['volumeNumberEnd'];
        }

        if (array_key_exists('customTitle', $body)) {
            if ($body['customTitle'] !== null && !is_string($body['customTitle'])) {
                throw new HttpException('Données invalides', 400);
            }
            $ct = is_string($body['customTitle']) ? trim($body['customTitle']) : null;
            if ($ct !== null && mb_strlen($ct) > 255) {
                throw new HttpException('Données invalides', 400);
            }
            $sets[] = 'custom_title = ?';
            $params[] = ($ct !== null && $ct !== '') ? $ct : null;
        }

        if (array_key_exists('notes', $body)) {
            if ($body['notes'] !== null && (!is_string($body['notes']) || mb_strlen($body['notes']) > 1000)) {
                throw new HttpException('Données invalides', 400);
            }
            $sets[] = 'notes = ?';
            $params[] = $body['notes'];
        }

        if (count($sets) > 0) {
            $params[] = $volumeId;
            $up = $pdo->prepare('UPDATE volumes SET ' . implode(', ', $sets) . ' WHERE id = ?');
            $up->execute($params);
        }

        Response::json(['ok' => true]);
    }
}

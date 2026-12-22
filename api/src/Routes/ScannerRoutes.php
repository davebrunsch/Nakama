<?php

declare(strict_types=1);

namespace Nakama\Routes;

use Nakama\Auth\Session;
use Nakama\Database;
use Nakama\HttpException;
use Nakama\Request;
use Nakama\Response;
use Nakama\Router;
use Nakama\Services\IsbnService;
use Nakama\Utils\Validation;
use PDO;

final class ScannerRoutes
{
    public static function register(Router $router): void
    {
        $router->get('/api/scanner/lookup', [self::class, 'lookup']);
        $router->post('/api/scanner/burst-add', [self::class, 'burstAdd']);
    }

    public static function lookup(Request $req): never
    {
        $user = Session::requireAuth($req);
        $pdo = Database::require();

        $rawIsbn = $req->query('isbn', '') ?? '';
        $isbn13 = IsbnService::normalizeIsbn13($rawIsbn);
        if ($isbn13 === null) {
            throw new HttpException('Code ISBN-13 invalide (13 chiffres commençant par 978 ou 979)', 400);
        }

        $metadata = IsbnService::resolveIsbn13($isbn13);
        if ($metadata === null) {
            throw new HttpException('ISBN invalide', 400);
        }

        $allSeries = $pdo->query('
            SELECT
                cs.id AS child_series_id,
                cs.child_id,
                cs.series_catalog_id,
                u.display_name AS child_display_name,
                u.avatar_color AS child_avatar_color,
                cs.tracked_edition,
                cs.total_volumes_edition_fr,
                cs.last_read_volume,
                cs.location,
                cs.custom_title_fr,
                sc.title_fr,
                sc.title_original
            FROM child_series cs
            INNER JOIN series_catalog sc ON cs.series_catalog_id = sc.id
            INNER JOIN users u ON cs.child_id = u.id
            ORDER BY u.display_name ASC, sc.title_fr ASC
        ')->fetchAll(PDO::FETCH_ASSOC);

        $isbnStmt = $pdo->prepare('
            SELECT child_series_id, volume_number, status, secret_gift_status
            FROM volumes
            WHERE isbn13 = ?
        ');
        $isbnStmt->execute([$isbn13]);
        $isbnMatches = $isbnStmt->fetchAll(PDO::FETCH_ASSOC);

        $isbnMatchedSeriesIds = [];
        foreach ($isbnMatches as $m) {
            $isbnMatchedSeriesIds[(int) $m['child_series_id']] = true;
        }

        $detectedNorm = !empty($metadata['detectedSeriesTitle'])
            ? Validation::normalizeTitleForMatch((string) $metadata['detectedSeriesTitle'])
            : '';

        $matchedSeries = [];
        foreach ($allSeries as $s) {
            $csId = (int) $s['child_series_id'];
            if (isset($isbnMatchedSeriesIds[$csId])) {
                $matchedSeries[] = $s;
                continue;
            }
            if ($detectedNorm === '') {
                continue;
            }
            $effectiveTitle = !empty($s['custom_title_fr']) ? (string) $s['custom_title_fr'] : (string) $s['title_fr'];
            $frNorm = Validation::normalizeTitleForMatch($effectiveTitle);
            $origNorm = !empty($s['title_original'])
                ? Validation::normalizeTitleForMatch((string) $s['title_original'])
                : '';

            $frHit = $frNorm !== '' && (str_contains($detectedNorm, $frNorm) || str_contains($frNorm, $detectedNorm));
            $origHit = $origNorm !== '' && (str_contains($detectedNorm, $origNorm) || str_contains($origNorm, $detectedNorm));
            if ($frHit || $origHit) {
                $matchedSeries[] = $s;
            }
        }

        $seriesVolumesByCs = [];
        if (count($matchedSeries) > 0) {
            $ids = array_map(static fn(array $s): int => (int) $s['child_series_id'], $matchedSeries);
            $placeholders = implode(',', array_fill(0, count($ids), '?'));
            $volStmt = $pdo->prepare("SELECT * FROM volumes WHERE child_series_id IN ($placeholders)");
            $volStmt->execute($ids);
            foreach ($volStmt->fetchAll(PDO::FETCH_ASSOC) as $v) {
                if ($v['category'] === 'MAIN') {
                    $seriesVolumesByCs[(int) $v['child_series_id']][] = $v;
                }
            }
        }

        $targetVol = $metadata['detectedVolumeNumber']
            ?? (isset($isbnMatches[0]['volume_number']) ? (int) $isbnMatches[0]['volume_number'] : null);

        $ownedByCatalog = [];
        if ($targetVol !== null) {
            foreach ($matchedSeries as $s) {
                $csId = (int) $s['child_series_id'];
                $sVols = $seriesVolumesByCs[$csId] ?? [];
                $found = Validation::findCoveringVolume($sVols, (int) $targetVol);
                if ($found !== null && ($found['status'] === 'OWNED' || $found['status'] === 'LOANED')) {
                    $catId = (int) $s['series_catalog_id'];
                    $ownedByCatalog[$catId][] = [
                        'childId' => (int) $s['child_id'],
                        'childDisplayName' => (string) $s['child_display_name'],
                        'location' => (string) $s['location'],
                    ];
                }
            }
        }

        $matches = [];
        foreach ($matchedSeries as $s) {
            $csId = (int) $s['child_series_id'];
            $childId = (int) $s['child_id'];
            $catId = (int) $s['series_catalog_id'];
            $sVols = $seriesVolumesByCs[$csId] ?? [];

            $volStatus = 'MISSING';
            $secretBoughtWarning = false;

            if ($targetVol !== null) {
                $found = Validation::findCoveringVolume($sVols, (int) $targetVol);
                if ($found !== null) {
                    $volStatus = (string) $found['status'];
                    if ($user['role'] === 'PARENT' && ($found['secret_gift_status'] ?? '') === 'BOUGHT_SECRET') {
                        $secretBoughtWarning = true;
                    }
                }
            }

            $siblingOwnedBy = [];
            foreach ($ownedByCatalog[$catId] ?? [] as $o) {
                if ($o['childId'] !== $childId) {
                    $siblingOwnedBy[] = [
                        'childDisplayName' => $o['childDisplayName'],
                        'location' => $o['location'],
                    ];
                }
            }

            $item = [
                'childSeriesId' => $csId,
                'childId' => $childId,
                'childDisplayName' => (string) $s['child_display_name'],
                'childAvatarColor' => (string) $s['child_avatar_color'],
                'seriesTitle' => !empty($s['custom_title_fr']) ? (string) $s['custom_title_fr'] : (string) $s['title_fr'],
                'trackedEdition' => (string) $s['tracked_edition'],
                'lastReadVolume' => (int) $s['last_read_volume'],
                'targetVolume' => $targetVol !== null ? (int) $targetVol : null,
                'volumeStatus' => $volStatus,
                'siblingOwnedBy' => $siblingOwnedBy,
            ];
            if ($user['role'] === 'PARENT') {
                $item['secretBoughtWarning'] = $secretBoughtWarning;
            }
            $matches[] = $item;
        }

        Response::json([
            'metadata' => $metadata,
            'matches' => $matches,
        ]);
    }

    public static function burstAdd(Request $req): never
    {
        $user = Session::requireAuth($req);
        $pdo = Database::require();

        $body = $req->json();
        if (!is_array($body)) {
            throw new HttpException('Données invalides', 400);
        }

        $childSeriesId = isset($body['childSeriesId']) && is_int($body['childSeriesId']) ? $body['childSeriesId'] : 0;
        $volumeNumber = isset($body['volumeNumber']) && is_int($body['volumeNumber']) ? $body['volumeNumber'] : -1;
        $rawIsbn = array_key_exists('isbn13', $body) ? $body['isbn13'] : null;
        $editionVariant = array_key_exists('editionVariant', $body) ? $body['editionVariant'] : null;

        if (
            $childSeriesId <= 0 ||
            $volumeNumber < 0 ||
            $volumeNumber > 500 ||
            ($rawIsbn !== null && (!is_string($rawIsbn) || strlen($rawIsbn) > 20)) ||
            ($editionVariant !== null && (!is_string($editionVariant) || !in_array($editionVariant, ['CLASSIC', 'COLLECTOR', 'PERFECT', 'DOUBLE'], true)))
        ) {
            throw new HttpException('Données invalides', 400);
        }

        $csStmt = $pdo->prepare('SELECT * FROM child_series WHERE id = ? LIMIT 1');
        $csStmt->execute([$childSeriesId]);
        $cs = $csStmt->fetch(PDO::FETCH_ASSOC);
        if (!is_array($cs)) {
            throw new HttpException('Série introuvable', 404);
        }
        if ($user['role'] === 'CHILD' && (int) $cs['child_id'] !== $user['id']) {
            throw new HttpException('Modification non autorisée', 403);
        }

        $cleanIsbn = is_string($rawIsbn) && $rawIsbn !== '' ? IsbnService::normalizeIsbn13($rawIsbn) : null;

        $volStmt = $pdo->prepare("SELECT * FROM volumes WHERE child_series_id = ? AND category = 'MAIN'");
        $volStmt->execute([$childSeriesId]);
        $mainVols = $volStmt->fetchAll(PDO::FETCH_ASSOC);

        $covering = Validation::findCoveringVolume($mainVols, $volumeNumber);
        if ($covering !== null) {
            $nextStatus = $covering['status'] === 'LOANED' ? 'LOANED' : 'OWNED';
            $sets = ['status = ?'];
            $params = [$nextStatus];

            if ($cleanIsbn !== null) {
                $sets[] = 'isbn13 = ?';
                $params[] = $cleanIsbn;
            }
            if (is_string($editionVariant)) {
                $sets[] = 'edition_variant = ?';
                $params[] = $editionVariant;
            }
            $params[] = (int) $covering['id'];

            $up = $pdo->prepare('UPDATE volumes SET ' . implode(', ', $sets) . ' WHERE id = ?');
            $up->execute($params);

            Response::json([
                'ok' => true,
                'alreadyExisted' => $covering['status'] === 'OWNED',
            ]);
        }

        $defaultVariant = is_string($editionVariant)
            ? $editionVariant
            : match ((string) $cs['tracked_edition']) {
                'PERFECT' => 'PERFECT',
                'DOUBLE' => 'DOUBLE',
                default => 'CLASSIC',
            };

        $ins = $pdo->prepare("
            INSERT INTO volumes (child_series_id, category, volume_number, edition_variant, isbn13, status)
            VALUES (?, 'MAIN', ?, ?, ?, 'OWNED')
        ");
        $ins->execute([$childSeriesId, $volumeNumber, $defaultVariant, $cleanIsbn]);

        if ($volumeNumber > (int) $cs['total_volumes_edition_fr']) {
            $upCs = $pdo->prepare('UPDATE child_series SET total_volumes_edition_fr = ? WHERE id = ?');
            $upCs->execute([$volumeNumber, $childSeriesId]);
        }

        Response::json([
            'ok' => true,
            'alreadyExisted' => false,
        ], 201);
    }
}

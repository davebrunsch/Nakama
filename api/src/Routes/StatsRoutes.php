<?php

declare(strict_types=1);

namespace Nakama\Routes;

use Nakama\Auth\Session;
use Nakama\Database;
use Nakama\Request;
use Nakama\Response;
use Nakama\Router;
use Nakama\Utils\Validation;
use PDO;

final class StatsRoutes
{
    public static function register(Router $router): void
    {
        $router->get('/api/stats', [self::class, 'getStats']);
        $router->get('/api/stats/export', [self::class, 'exportBackup']);
    }

    public static function getStats(Request $req): never
    {
        $user = Session::requireAuth($req);
        $pdo = Database::require();
        $isParent = $user['role'] === 'PARENT';

        $allChildren = $pdo->query("
            SELECT id, display_name, avatar_color
            FROM users
            WHERE role = 'CHILD'
            ORDER BY display_name ASC
        ")->fetchAll(PDO::FETCH_ASSOC);

        $seriesRows = $pdo->query('
            SELECT
                cs.id,
                cs.child_id,
                cs.total_volumes_edition_fr,
                cs.last_read_volume,
                cs.tracking_status,
                cs.location,
                sc.publisher_fr
            FROM child_series cs
            INNER JOIN series_catalog sc ON cs.series_catalog_id = sc.id
        ')->fetchAll(PDO::FETCH_ASSOC);

        $visibleSeries = $isParent
            ? $seriesRows
            : array_values(array_filter(
                $seriesRows,
                static fn(array $s): bool => (int) $s['child_id'] === $user['id']
            ));

        $allVols = $pdo->query('SELECT * FROM volumes')->fetchAll(PDO::FETCH_ASSOC);
        $volsBySeries = [];
        foreach ($allVols as $v) {
            $volsBySeries[(int) $v['child_series_id']][] = $v;
        }

        $totalVolumesOwned = 0;
        $totalVolumesRead = 0;
        $totalLoans = 0;
        $overdueLoans = 0;
        $completedSeries = 0;

        $byLocation = ['PAPA' => 0, 'MAMAN' => 0, 'SHARED' => 0];
        $publisherCounts = [];
        $childStatsMap = [];

        $now = time();
        foreach ($visibleSeries as $s) {
            $sId = (int) $s['id'];
            $childId = (int) $s['child_id'];
            $totalEd = (int) $s['total_volumes_edition_fr'];
            $lastRead = (int) $s['last_read_volume'];

            $sVols = $volsBySeries[$sId] ?? [];
            $stats = Validation::computeCollectionStats($sVols, $totalEd);
            $readCount = min($lastRead, $stats['ownedCount']);

            $totalVolumesOwned += $stats['ownedCount'];
            $totalVolumesRead += $readCount;

            if ($s['tracking_status'] === 'COMPLETED' || ($totalEd > 0 && $stats['ownedCount'] >= $totalEd)) {
                $completedSeries++;
            }

            $loc = (string) $s['location'];
            $byLocation[$loc] = ($byLocation[$loc] ?? 0) + $stats['ownedCount'];

            if (!empty($s['publisher_fr'])) {
                $pub = (string) $s['publisher_fr'];
                $publisherCounts[$pub] = ($publisherCounts[$pub] ?? 0) + 1;
            }

            if (!isset($childStatsMap[$childId])) {
                $childStatsMap[$childId] = [
                    'seriesCount' => 0,
                    'volumesOwned' => 0,
                    'volumesRead' => 0,
                ];
            }
            $childStatsMap[$childId]['seriesCount']++;
            $childStatsMap[$childId]['volumesOwned'] += $stats['ownedCount'];
            $childStatsMap[$childId]['volumesRead'] += $readCount;

            foreach ($sVols as $v) {
                if ($v['status'] === 'LOANED') {
                    $totalLoans++;
                    if (!empty($v['loaned_at'])) {
                        $loanedTs = strtotime((string) $v['loaned_at'] . ' UTC') ?: $now;
                        $days = intdiv($now - $loanedTs, 86400);
                        if ($days >= 30) {
                            $overdueLoans++;
                        }
                    }
                }
            }
        }

        $visibleChildren = $isParent
            ? $allChildren
            : array_values(array_filter(
                $allChildren,
                static fn(array $ch): bool => (int) $ch['id'] === $user['id']
            ));

        $byChild = [];
        foreach ($visibleChildren as $ch) {
            $chId = (int) $ch['id'];
            $st = $childStatsMap[$chId] ?? [
                'seriesCount' => 0,
                'volumesOwned' => 0,
                'volumesRead' => 0,
            ];
            $byChild[] = [
                'childId' => $chId,
                'displayName' => (string) $ch['display_name'],
                'avatarColor' => (string) $ch['avatar_color'],
                'seriesCount' => $st['seriesCount'],
                'volumesOwned' => $st['volumesOwned'],
                'volumesRead' => $st['volumesRead'],
            ];
        }

        arsort($publisherCounts);
        $topPublishers = [];
        foreach (array_slice($publisherCounts, 0, 5, true) as $name => $cnt) {
            $topPublishers[] = [
                'name' => (string) $name,
                'count' => (int) $cnt,
            ];
        }

        $giftBudget = null;
        if ($isParent) {
            $wishes = $pdo->query("SELECT estimated_price FROM wishlist_items WHERE gift_status <> 'GIFTED'")->fetchAll(PDO::FETCH_ASSOC);
            $sum = 0.0;
            foreach ($wishes as $w) {
                $sum += $w['estimated_price'] !== null ? (float) $w['estimated_price'] : 0.0;
            }
            $giftBudget = [
                'totalEstimated' => round($sum, 2),
                'itemCount' => count($wishes),
            ];
        }

        Response::json([
            'totalSeries' => count($visibleSeries),
            'totalVolumesOwned' => $totalVolumesOwned,
            'totalVolumesRead' => $totalVolumesRead,
            'totalLoans' => $totalLoans,
            'overdueLoans' => $overdueLoans,
            'completedSeries' => $completedSeries,
            'byLocation' => $byLocation,
            'byChild' => $byChild,
            'topPublishers' => $topPublishers,
            'giftBudget' => $giftBudget,
        ]);
    }

    public static function exportBackup(Request $req): never
    {
        Session::requireParent($req);
        $pdo = Database::require();

        $allUsers = [];
        foreach ($pdo->query('SELECT id, username, display_name, role, avatar_color FROM users')->fetchAll(PDO::FETCH_ASSOC) as $u) {
            $allUsers[] = [
                'id' => (int) $u['id'],
                'username' => (string) $u['username'],
                'displayName' => (string) $u['display_name'],
                'role' => (string) $u['role'],
                'avatarColor' => (string) $u['avatar_color'],
            ];
        }

        $catalog = [];
        foreach ($pdo->query('SELECT * FROM series_catalog')->fetchAll(PDO::FETCH_ASSOC) as $c) {
            $catalog[] = [
                'id' => (int) $c['id'],
                'anilistId' => $c['anilist_id'] !== null ? (int) $c['anilist_id'] : null,
                'titleFr' => (string) $c['title_fr'],
                'titleOriginal' => $c['title_original'] !== null ? (string) $c['title_original'] : null,
                'synopsis' => $c['synopsis'] !== null ? (string) $c['synopsis'] : null,
                'coverUrl' => $c['cover_url'] !== null ? (string) $c['cover_url'] : null,
                'statusFr' => (string) $c['status_fr'],
                'publisherFr' => $c['publisher_fr'] !== null ? (string) $c['publisher_fr'] : null,
            ];
        }

        $libraries = [];
        foreach ($pdo->query('SELECT * FROM child_series')->fetchAll(PDO::FETCH_ASSOC) as $cs) {
            $libraries[] = [
                'id' => (int) $cs['id'],
                'childId' => (int) $cs['child_id'],
                'seriesCatalogId' => (int) $cs['series_catalog_id'],
                'customTitleFr' => $cs['custom_title_fr'] !== null ? (string) $cs['custom_title_fr'] : null,
                'trackedEdition' => (string) $cs['tracked_edition'],
                'totalVolumesEditionFr' => (int) $cs['total_volumes_edition_fr'],
                'lastReadVolume' => (int) $cs['last_read_volume'],
                'trackingStatus' => (string) $cs['tracking_status'],
                'location' => (string) $cs['location'],
                'rating' => $cs['rating'] !== null ? (int) $cs['rating'] : null,
                'review' => $cs['review'] !== null ? (string) $cs['review'] : null,
            ];
        }

        $allVolumes = [];
        foreach ($pdo->query('SELECT * FROM volumes')->fetchAll(PDO::FETCH_ASSOC) as $v) {
            $allVolumes[] = Validation::formatVolume($v, true);
        }

        $wishes = [];
        foreach ($pdo->query('SELECT * FROM wishlist_items')->fetchAll(PDO::FETCH_ASSOC) as $w) {
            $wishes[] = [
                'id' => (int) $w['id'],
                'childId' => (int) $w['child_id'],
                'seriesCatalogId' => $w['series_catalog_id'] !== null ? (int) $w['series_catalog_id'] : null,
                'characterCatalogId' => $w['character_catalog_id'] !== null ? (int) $w['character_catalog_id'] : null,
                'title' => (string) $w['title'],
                'imageUrl' => $w['image_url'] !== null ? (string) $w['image_url'] : null,
                'childNotes' => $w['child_notes'] !== null ? (string) $w['child_notes'] : null,
                'isParentSecret' => (bool) $w['is_parent_secret'],
                'giftStatus' => (string) $w['gift_status'],
                'handledByParentId' => $w['handled_by_parent_id'] !== null ? (int) $w['handled_by_parent_id'] : null,
                'estimatedPrice' => $w['estimated_price'] !== null ? (float) $w['estimated_price'] : null,
                'merchantUrl' => $w['merchant_url'] !== null ? (string) $w['merchant_url'] : null,
                'parentNotes' => $w['parent_notes'] !== null ? (string) $w['parent_notes'] : null,
            ];
        }

        $dateStr = gmdate('Y-m-d');
        Response::json([
            'exportedAt' => gmdate('Y-m-d\TH:i:s.000\Z'),
            'app' => 'Nakama',
            'users' => $allUsers,
            'seriesCatalog' => $catalog,
            'childSeries' => $libraries,
            'volumes' => $allVolumes,
            'wishlistItems' => $wishes,
        ], 200, [
            'Content-Disposition' => 'attachment; filename="nakama-backup-' . $dateStr . '.json"',
        ]);
    }
}

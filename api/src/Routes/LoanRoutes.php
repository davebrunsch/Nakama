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

final class LoanRoutes
{
    public static function register(Router $router): void
    {
        $router->get('/api/loans', [self::class, 'listLoans']);
        $router->post('/api/loans/volumes/:volumeId/loan', [self::class, 'loanVolume']);
        $router->post('/api/loans/volumes/:volumeId/return', [self::class, 'returnVolume']);
    }

    public static function listLoans(Request $req): never
    {
        $user = Session::requireAuth($req);
        $pdo = Database::require();

        $sql = "
            SELECT
                v.id AS volume_id,
                v.child_series_id,
                v.volume_number,
                v.volume_number_end,
                v.loaned_to_user_id,
                v.loaned_to_name,
                v.loaned_at,
                cs.child_id AS owner_id,
                u.display_name AS owner_name,
                u.avatar_color AS owner_color,
                sc.title_fr AS series_title,
                sc.cover_url
            FROM volumes v
            INNER JOIN child_series cs ON v.child_series_id = cs.id
            INNER JOIN users u ON cs.child_id = u.id
            INNER JOIN series_catalog sc ON cs.series_catalog_id = sc.id
            WHERE v.status = 'LOANED'
        ";

        if ($user['role'] === 'PARENT') {
            $stmt = $pdo->query($sql . ' ORDER BY v.loaned_at ASC');
        } else {
            $stmt = $pdo->prepare($sql . ' AND (cs.child_id = ? OR v.loaned_to_user_id = ?) ORDER BY v.loaned_at ASC');
            $stmt->execute([$user['id'], $user['id']]);
        }
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

        $allUsers = $pdo->query('SELECT id, display_name FROM users')->fetchAll(PDO::FETCH_ASSOC);
        $userMap = [];
        foreach ($allUsers as $u) {
            $userMap[(int) $u['id']] = (string) $u['display_name'];
        }

        $now = time();
        $items = [];
        $overdueCount = 0;

        foreach ($rows as $r) {
            $loanedAtTs = !empty($r['loaned_at']) ? (strtotime((string) $r['loaned_at'] . ' UTC') ?: $now) : $now;
            $daysLoaned = max(0, intdiv($now - $loanedAtTs, 86400));
            $loanedToUserId = $r['loaned_to_user_id'] !== null ? (int) $r['loaned_to_user_id'] : null;
            $loanedToName = $r['loaned_to_name'] !== null ? (string) $r['loaned_to_name'] : null;

            $borrowerName = $loanedToUserId !== null
                ? ($userMap[$loanedToUserId] ?? $loanedToName ?? 'Fratrie')
                : ($loanedToName ?? 'Copain');

            $isOverdue = $daysLoaned >= 30;
            if ($isOverdue) {
                $overdueCount++;
            }

            $ownerId = (int) $r['owner_id'];
            $items[] = [
                'volumeId' => (int) $r['volume_id'],
                'childSeriesId' => (int) $r['child_series_id'],
                'volumeNumber' => (int) $r['volume_number'],
                'volumeNumberEnd' => $r['volume_number_end'] !== null ? (int) $r['volume_number_end'] : null,
                'loanedToUserId' => $loanedToUserId,
                'loanedToName' => $loanedToName,
                'loanedAt' => Validation::formatIsoDate($r['loaned_at']),
                'ownerId' => $ownerId,
                'ownerName' => (string) $r['owner_name'],
                'ownerColor' => (string) $r['owner_color'],
                'seriesTitle' => (string) $r['series_title'],
                'coverUrl' => $r['cover_url'] !== null ? (string) $r['cover_url'] : null,
                'borrowerName' => $borrowerName,
                'daysLoaned' => $daysLoaned,
                'isOverdue' => $isOverdue,
                'canReturn' => $user['role'] === 'PARENT' || $ownerId === $user['id'],
            ];
        }

        Response::json([
            'loans' => $items,
            'overdueCount' => $overdueCount,
        ]);
    }

    public static function loanVolume(Request $req): never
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

        $ownerChildId = (int) $row['child_id'];
        if ($user['role'] === 'CHILD' && $ownerChildId !== $user['id']) {
            throw new HttpException('Modification non autorisée', 403);
        }

        $body = $req->json();
        if (!is_array($body)) {
            throw new HttpException('Données invalides', 400);
        }

        $loanedToUserId = null;
        if (isset($body['loanedToUserId']) && $body['loanedToUserId'] !== null) {
            if (!is_int($body['loanedToUserId']) || $body['loanedToUserId'] <= 0) {
                throw new HttpException('Données invalides', 400);
            }
            $loanedToUserId = $body['loanedToUserId'];
        }

        $loanedToName = null;
        if (isset($body['loanedToName']) && $body['loanedToName'] !== null) {
            if (!is_string($body['loanedToName'])) {
                throw new HttpException('Données invalides', 400);
            }
            $trimmed = trim($body['loanedToName']);
            if ($trimmed !== '') {
                if (mb_strlen($trimmed) > 120) {
                    throw new HttpException('Données invalides', 400);
                }
                $loanedToName = $trimmed;
            }
        }

        if ($loanedToUserId === null && $loanedToName === null) {
            throw new HttpException('Indiquez à qui le tome est prêté', 400);
        }

        if ($loanedToUserId !== null && $loanedToUserId === $ownerChildId) {
            throw new HttpException('Impossible de prêter un tome à son propre propriétaire', 400);
        }

        $up = $pdo->prepare("
            UPDATE volumes
            SET status = 'LOANED',
                loaned_to_user_id = ?,
                loaned_to_name = ?,
                loaned_at = ?
            WHERE id = ?
        ");
        $up->execute([
            $loanedToUserId,
            $loanedToUserId !== null ? null : $loanedToName,
            gmdate('Y-m-d H:i:s'),
            $volumeId,
        ]);

        Response::json(['ok' => true]);
    }

    public static function returnVolume(Request $req): never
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

        $up = $pdo->prepare("
            UPDATE volumes
            SET status = 'OWNED',
                loaned_to_user_id = NULL,
                loaned_to_name = NULL,
                loaned_at = NULL
            WHERE id = ?
        ");
        $up->execute([$volumeId]);

        Response::json(['ok' => true]);
    }
}

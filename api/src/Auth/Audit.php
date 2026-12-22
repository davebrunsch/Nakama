<?php

declare(strict_types=1);

namespace Nakama\Auth;

use Nakama\Database;
use Nakama\Request;

final class Audit
{
    private const RETENTION_DAYS = 90;

    public static function summarizeUserAgent(?string $ua): string
    {
        if ($ua === null || trim($ua) === '') {
            return 'Appareil inconnu';
        }

        $os = 'Autre';
        if (stripos($ua, 'iPhone') !== false) {
            $os = 'iPhone';
        } elseif (stripos($ua, 'iPad') !== false) {
            $os = 'iPad';
        } elseif (stripos($ua, 'Android') !== false) {
            $os = 'Android';
        } elseif (preg_match('/Mac OS X|Macintosh/i', $ua)) {
            $os = 'macOS';
        } elseif (stripos($ua, 'Windows') !== false) {
            $os = 'Windows';
        } elseif (stripos($ua, 'Linux') !== false) {
            $os = 'Linux';
        }

        $browser = '';
        if (stripos($ua, 'Edg/') !== false) {
            $browser = 'Edge';
        } elseif (stripos($ua, 'Firefox/') !== false) {
            $browser = 'Firefox';
        } elseif (preg_match('/CriOS|Chrome\//i', $ua)) {
            $browser = 'Chrome';
        } elseif (stripos($ua, 'Safari/') !== false) {
            $browser = 'Safari';
        }

        return $browser !== '' ? ($os . ' · ' . $browser) : $os;
    }

    /**
     * @param array{userId?: int|null, username: string, action: string, success: bool, detail?: string|null} $entry
     */
    public static function log(Request $req, array $entry): void
    {
        $pdo = Database::get();
        if ($pdo === null) {
            return;
        }

        try {
            $ip = mb_substr($req->clientIp(), 0, 64);
            $ua = $req->userAgent();
            $detail = isset($entry['detail']) && $entry['detail'] !== null
                ? mb_substr((string) $entry['detail'], 0, 255)
                : null;

            $stmt = $pdo->prepare('
                INSERT INTO auth_audit_logs (user_id, username, action, success, ip, user_agent, detail)
                VALUES (?, ?, ?, ?, ?, ?, ?)
            ');
            $stmt->execute([
                $entry['userId'] ?? null,
                mb_substr($entry['username'], 0, 64),
                mb_substr($entry['action'], 0, 40),
                $entry['success'] ? 1 : 0,
                $ip,
                $ua,
                $detail,
            ]);

            if (random_int(1, 50) === 1) {
                $purge = $pdo->prepare(
                    'DELETE FROM auth_audit_logs WHERE created_at < DATE_SUB(NOW(), INTERVAL ? DAY)'
                );
                $purge->execute([self::RETENTION_DAYS]);
            }
        } catch (\Throwable $e) {
            error_log('Nakama Audit::log warning: ' . $e->getMessage());
        }
    }
}

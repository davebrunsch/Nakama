<?php

declare(strict_types=1);

namespace Nakama\Auth;

use Nakama\Database;
use PDO;

final class RateLimit
{
    private const WINDOW_SEC = 900; // 15 minutes
    private const DEFAULT_MAX_ATTEMPTS = 10;

    /**
     * @return array{allowed: bool, retryAfterSec?: int}
     */
    public static function check(string $key, int $maxAttempts = self::DEFAULT_MAX_ATTEMPTS): array
    {
        $pdo = Database::get();
        if ($pdo === null) {
            return ['allowed' => true];
        }

        try {
            $now = time();
            $stmt = $pdo->prepare(
                'SELECT attempts, UNIX_TIMESTAMP(reset_at) AS reset_ts FROM auth_rate_limits WHERE rate_key = ? LIMIT 1'
            );
            $stmt->execute([substr($key, 0, 160)]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);
            if (!is_array($row)) {
                return ['allowed' => true];
            }

            $resetTs = (int) $row['reset_ts'];
            if ($now >= $resetTs) {
                $del = $pdo->prepare('DELETE FROM auth_rate_limits WHERE rate_key = ?');
                $del->execute([substr($key, 0, 160)]);
                return ['allowed' => true];
            }

            if ((int) $row['attempts'] >= $maxAttempts) {
                return [
                    'allowed' => false,
                    'retryAfterSec' => max(1, $resetTs - $now),
                ];
            }

            return ['allowed' => true];
        } catch (\Throwable) {
            return ['allowed' => true];
        }
    }

    public static function recordFailure(string $key): void
    {
        $pdo = Database::get();
        if ($pdo === null) {
            return;
        }

        try {
            // Opportunistic cleanup (1 in 20 failures)
            if (random_int(1, 20) === 1) {
                $pdo->exec('DELETE FROM auth_rate_limits WHERE reset_at <= NOW()');
            }

            $stmt = $pdo->prepare('
                INSERT INTO auth_rate_limits (rate_key, attempts, reset_at)
                VALUES (?, 1, DATE_ADD(NOW(), INTERVAL ? SECOND))
                ON DUPLICATE KEY UPDATE
                    attempts = IF(reset_at <= NOW(), 1, attempts + 1),
                    reset_at = IF(reset_at <= NOW(), DATE_ADD(NOW(), INTERVAL ? SECOND), reset_at)
            ');
            $safeKey = substr($key, 0, 160);
            $stmt->execute([$safeKey, self::WINDOW_SEC, self::WINDOW_SEC]);
        } catch (\Throwable) {
            // Non-blocking
        }
    }

    public static function clear(string $key): void
    {
        $pdo = Database::get();
        if ($pdo === null) {
            return;
        }

        try {
            $stmt = $pdo->prepare('DELETE FROM auth_rate_limits WHERE rate_key = ?');
            $stmt->execute([substr($key, 0, 160)]);
        } catch (\Throwable) {
            // Non-blocking
        }
    }
}

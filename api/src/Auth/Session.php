<?php

declare(strict_types=1);

namespace Nakama\Auth;

use Nakama\Database;
use Nakama\Env;
use Nakama\HttpException;
use Nakama\Request;
use PDO;

final class Session
{
    public const COOKIE_NAME = 'nakama_session';
    private const SESSION_TTL_DAYS = 30;

    public static function getSecret(): string
    {
        $secret = Env::get('SESSION_SECRET');
        if (Env::isProduction() && ($secret === null || strlen($secret) < 32)) {
            throw new \RuntimeException(
                'SESSION_SECRET manquant ou trop court (32+ caractères requis en production)'
            );
        }
        return ($secret !== null && $secret !== '') ? $secret : 'dev-insecure-secret-change-me';
    }

    public static function hashToken(string $rawToken): string
    {
        return hash_hmac('sha256', $rawToken, self::getSecret());
    }

    public static function revokeUserSessions(int $userId): void
    {
        $pdo = Database::get();
        if ($pdo === null) {
            return;
        }
        $stmt = $pdo->prepare('DELETE FROM sessions WHERE user_id = ?');
        $stmt->execute([$userId]);
    }

    public static function create(Request $req, int $userId): void
    {
        $pdo = Database::require();

        try {
            $pdo->exec('DELETE FROM sessions WHERE expires_at < UTC_TIMESTAMP()');
        } catch (\Throwable) {
            // Non-blocking cleanup
        }

        $rawToken = bin2hex(random_bytes(32));
        $tokenHash = self::hashToken($rawToken);
        $ttlSec = self::SESSION_TTL_DAYS * 24 * 60 * 60;
        $expiresAt = gmdate('Y-m-d H:i:s', time() + $ttlSec);

        $stmt = $pdo->prepare(
            'INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)'
        );
        $stmt->execute([$tokenHash, $userId, $expiresAt]);

        if (!headers_sent()) {
            setcookie(self::COOKIE_NAME, $rawToken, [
                'expires' => time() + $ttlSec,
                'path' => '/',
                'secure' => $req->isHttps(),
                'httponly' => true,
                'samesite' => 'Lax',
            ]);
        }
    }

    public static function destroy(Request $req): void
    {
        $rawToken = $req->cookie(self::COOKIE_NAME);

        if (!headers_sent()) {
            setcookie(self::COOKIE_NAME, '', [
                'expires' => time() - 3600,
                'path' => '/',
                'secure' => $req->isHttps(),
                'httponly' => true,
                'samesite' => 'Lax',
            ]);
        }

        if ($rawToken === null || $rawToken === '') {
            return;
        }

        $pdo = Database::get();
        if ($pdo === null) {
            return;
        }

        $tokenHash = self::hashToken($rawToken);
        $stmt = $pdo->prepare('DELETE FROM sessions WHERE token_hash = ?');
        $stmt->execute([$tokenHash]);
    }

    /**
     * @return array{id: int, username: string, displayName: string, role: string, avatarColor: string, totpEnabled: bool}|null
     */
    public static function getUser(Request $req): ?array
    {
        $rawToken = $req->cookie(self::COOKIE_NAME);
        if ($rawToken === null || $rawToken === '') {
            return null;
        }

        $pdo = Database::get();
        if ($pdo === null) {
            return null;
        }

        $tokenHash = self::hashToken($rawToken);
        $stmt = $pdo->prepare('
            SELECT u.id, u.username, u.display_name, u.role, u.avatar_color, u.totp_enabled
            FROM sessions s
            INNER JOIN users u ON s.user_id = u.id
            WHERE s.token_hash = ? AND s.expires_at > UTC_TIMESTAMP()
            LIMIT 1
        ');
        $stmt->execute([$tokenHash]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!is_array($row)) {
            return null;
        }

        return self::formatSafeUser($row);
    }

    /**
     * @return array{id: int, username: string, displayName: string, role: string, avatarColor: string, totpEnabled: bool}
     */
    public static function requireAuth(Request $req): array
    {
        if ($req->user !== null) {
            /** @var array{id: int, username: string, displayName: string, role: string, avatarColor: string, totpEnabled: bool} */
            return $req->user;
        }
        $user = self::getUser($req);
        if ($user === null) {
            throw new HttpException('Authentification requise', 401);
        }
        $req->user = $user;
        return $user;
    }

    /**
     * @return array{id: int, username: string, displayName: string, role: string, avatarColor: string, totpEnabled: bool}
     */
    public static function requireParent(Request $req): array
    {
        $user = self::requireAuth($req);
        if ($user['role'] !== 'PARENT') {
            throw new HttpException('Accès réservé aux parents', 403);
        }
        return $user;
    }

    /**
     * @param array<string, mixed> $row
     * @return array{id: int, username: string, displayName: string, role: string, avatarColor: string, totpEnabled: bool}
     */
    public static function formatSafeUser(array $row): array
    {
        return [
            'id' => (int) $row['id'],
            'username' => (string) $row['username'],
            'displayName' => (string) $row['display_name'],
            'role' => (string) $row['role'],
            'avatarColor' => (string) $row['avatar_color'],
            'totpEnabled' => (bool) $row['totp_enabled'],
        ];
    }
}

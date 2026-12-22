<?php

declare(strict_types=1);

namespace Nakama\Routes;

use Nakama\Auth\Audit;
use Nakama\Auth\Password;
use Nakama\Auth\RateLimit;
use Nakama\Auth\Session;
use Nakama\Auth\Totp;
use Nakama\Database;
use Nakama\HttpException;
use Nakama\Request;
use Nakama\Response;
use Nakama\Router;
use PDO;

final class AuthRoutes
{
    public static function register(Router $router): void
    {
        $router->get('/api/auth/setup-status', [self::class, 'setupStatus']);
        $router->post('/api/auth/setup', [self::class, 'setup']);
        $router->post('/api/auth/login', [self::class, 'login']);
        $router->post('/api/auth/login/mfa', [self::class, 'loginMfa']);
        $router->post('/api/auth/mfa/setup', [self::class, 'mfaSetup']);
        $router->post('/api/auth/mfa/enable', [self::class, 'mfaEnable']);
        $router->post('/api/auth/mfa/disable', [self::class, 'mfaDisable']);
        $router->post('/api/auth/logout', [self::class, 'logout']);
        $router->get('/api/auth/me', [self::class, 'me']);
    }

    public static function setupStatus(Request $req): never
    {
        $cfg = Database::resolveConfig();
        if ($cfg === null) {
            Response::json([
                'dbConfigured' => false,
                'needsSetup' => false,
                'reason' => Database::lastError() ?? 'DATABASE_URL manquant',
            ]);
        }

        $pdo = Database::get();
        if ($pdo === null) {
            Response::json([
                'dbConfigured' => false,
                'needsSetup' => false,
                'reason' => Database::lastError() ?? 'Erreur SQL inconnue',
            ]);
        }

        try {
            $total = (int) $pdo->query('SELECT COUNT(*) FROM users')->fetchColumn();
            Response::json([
                'dbConfigured' => true,
                'needsSetup' => $total === 0,
            ]);
        } catch (\Throwable $e) {
            Response::json([
                'dbConfigured' => false,
                'needsSetup' => false,
                'reason' => $e->getMessage(),
            ]);
        }
    }

    public static function setup(Request $req): never
    {
        $pdo = Database::require();

        $total = (int) $pdo->query('SELECT COUNT(*) FROM users')->fetchColumn();
        if ($total > 0) {
            throw new HttpException('Initialisation déjà effectuée', 403);
        }

        $body = $req->json();
        if (!is_array($body)) {
            throw new HttpException('Données invalides', 400);
        }

        $usernameRaw = isset($body['username']) && is_string($body['username']) ? trim($body['username']) : '';
        $displayName = isset($body['displayName']) && is_string($body['displayName']) ? trim($body['displayName']) : '';
        $password = isset($body['password']) && is_string($body['password']) ? $body['password'] : '';
        $avatarColor = isset($body['avatarColor']) && is_string($body['avatarColor']) ? $body['avatarColor'] : '#6366f1';

        if (
            mb_strlen($usernameRaw) < 2 ||
            mb_strlen($usernameRaw) > 64 ||
            !preg_match('/^[\p{L}0-9_.-]+$/u', $usernameRaw) ||
            $displayName === '' ||
            mb_strlen($displayName) > 120 ||
            strlen($password) < 8 ||
            strlen($password) > 128 ||
            !preg_match('/^#[0-9a-fA-F]{6}$/', $avatarColor)
        ) {
            throw new HttpException('Données invalides', 400);
        }

        $username = mb_strtolower($usernameRaw, 'UTF-8');
        $passwordHash = Password::hash($password);

        $stmt = $pdo->prepare('
            INSERT INTO users (username, display_name, password_hash, role, avatar_color)
            VALUES (?, ?, ?, ?, ?)
        ');
        $stmt->execute([$username, $displayName, $passwordHash, 'PARENT', $avatarColor]);
        $userId = (int) $pdo->lastInsertId();

        Session::create($req, $userId);
        Audit::log($req, [
            'userId' => $userId,
            'username' => $username,
            'action' => 'USER_CREATED',
            'success' => true,
            'detail' => 'Compte Parent initial',
        ]);

        Response::json([
            'user' => [
                'id' => $userId,
                'username' => $username,
                'displayName' => $displayName,
                'role' => 'PARENT',
                'avatarColor' => $avatarColor,
                'totpEnabled' => false,
            ],
        ], 201);
    }

    public static function login(Request $req): never
    {
        $pdo = Database::require();

        $ip = $req->clientIp();
        $ipLimit = RateLimit::check('ip:' . $ip, 10);
        if (!$ipLimit['allowed']) {
            Audit::log($req, [
                'username' => 'unknown',
                'action' => 'LOGIN_RATE_LIMITED',
                'success' => false,
                'detail' => 'Blocage IP (trop de tentatives)',
            ]);
            throw new HttpException(
                'Trop de tentatives. Réessayez dans quelques minutes.',
                429,
                null,
                ['Retry-After' => (string) ($ipLimit['retryAfterSec'] ?? 900)]
            );
        }

        $body = $req->json();
        $usernameRaw = is_array($body) && isset($body['username']) && is_string($body['username'])
            ? trim($body['username'])
            : '';
        $password = is_array($body) && isset($body['password']) && is_string($body['password'])
            ? $body['password']
            : '';

        if (
            mb_strlen($usernameRaw) < 2 ||
            mb_strlen($usernameRaw) > 64 ||
            strlen($password) < 4 ||
            strlen($password) > 128
        ) {
            throw new HttpException('Identifiants invalides', 400);
        }

        $normalizedUsername = mb_strtolower($usernameRaw, 'UTF-8');
        $userKey = 'user:' . $ip . ':' . $normalizedUsername;
        $accountKey = 'account:' . $normalizedUsername;

        $userLimit = RateLimit::check($userKey, 8);
        $accountLimit = RateLimit::check($accountKey, 15);
        if (!$userLimit['allowed'] || !$accountLimit['allowed']) {
            Audit::log($req, [
                'username' => $normalizedUsername,
                'action' => 'LOGIN_RATE_LIMITED',
                'success' => false,
                'detail' => !$accountLimit['allowed']
                    ? 'Blocage compte (multi-IP)'
                    : 'Blocage identifiant',
            ]);
            $retry = $userLimit['retryAfterSec'] ?? $accountLimit['retryAfterSec'] ?? 900;
            throw new HttpException(
                'Trop de tentatives. Réessayez dans quelques minutes.',
                429,
                null,
                ['Retry-After' => (string) $retry]
            );
        }

        $stmt = $pdo->prepare('SELECT * FROM users WHERE username = ? LIMIT 1');
        $stmt->execute([$normalizedUsername]);
        $user = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!is_array($user)) {
            Password::verifyDummy($password);
            RateLimit::recordFailure('ip:' . $ip);
            RateLimit::recordFailure($userKey);
            RateLimit::recordFailure($accountKey);
            Audit::log($req, [
                'username' => $normalizedUsername,
                'action' => 'LOGIN_FAILED',
                'success' => false,
                'detail' => 'Compte inconnu',
            ]);
            throw new HttpException('Identifiant ou mot de passe incorrect', 401);
        }

        $check = Password::verify($password, (string) $user['password_hash']);
        if (!$check['valid']) {
            RateLimit::recordFailure('ip:' . $ip);
            RateLimit::recordFailure($userKey);
            RateLimit::recordFailure($accountKey);
            Audit::log($req, [
                'userId' => (int) $user['id'],
                'username' => (string) $user['username'],
                'action' => 'LOGIN_FAILED',
                'success' => false,
                'detail' => 'Mot de passe incorrect',
            ]);
            throw new HttpException('Identifiant ou mot de passe incorrect', 401);
        }

        // Transparent upgrade from legacy Node.js scrypt hash to PHP native Argon2id/Bcrypt
        if ($check['needsRehash']) {
            $newHash = Password::hash($password);
            $up = $pdo->prepare('UPDATE users SET password_hash = ? WHERE id = ?');
            $up->execute([$newHash, (int) $user['id']]);
        }

        if (!empty($user['totp_enabled']) && !empty($user['totp_secret'])) {
            $mfaToken = Totp::createMfaChallengeToken((int) $user['id']);
            Response::json([
                'mfaRequired' => true,
                'mfaToken' => $mfaToken,
                'displayName' => (string) $user['display_name'],
            ]);
        }

        RateLimit::clear('ip:' . $ip);
        RateLimit::clear($userKey);
        RateLimit::clear($accountKey);
        Session::create($req, (int) $user['id']);
        Audit::log($req, [
            'userId' => (int) $user['id'],
            'username' => (string) $user['username'],
            'action' => 'LOGIN_SUCCESS',
            'success' => true,
            'detail' => 'Mot de passe',
        ]);

        Response::json([
            'user' => Session::formatSafeUser($user),
        ]);
    }

    public static function loginMfa(Request $req): never
    {
        $pdo = Database::require();

        $ip = $req->clientIp();
        $mfaIpLimit = RateLimit::check('mfa:ip:' . $ip, 8);
        if (!$mfaIpLimit['allowed']) {
            throw new HttpException(
                'Trop de tentatives MFA. Réessayez plus tard.',
                429,
                null,
                ['Retry-After' => (string) ($mfaIpLimit['retryAfterSec'] ?? 900)]
            );
        }

        $body = $req->json();
        $mfaToken = is_array($body) && isset($body['mfaToken']) && is_string($body['mfaToken'])
            ? $body['mfaToken']
            : '';
        $code = is_array($body) && isset($body['code']) && is_string($body['code'])
            ? trim($body['code'])
            : '';

        if (strlen($mfaToken) < 10 || strlen($mfaToken) > 512 || strlen($code) < 6 || strlen($code) > 12) {
            throw new HttpException('Code à 6 chiffres requis', 400);
        }

        $challenge = Totp::verifyMfaChallengeToken($mfaToken);
        if ($challenge === null) {
            throw new HttpException('Session de vérification expirée, reconnectez-vous.', 401);
        }

        $mfaUserKey = 'mfa:user:' . $challenge['userId'];
        $mfaUserLimit = RateLimit::check($mfaUserKey, 5);
        if (!$mfaUserLimit['allowed']) {
            throw new HttpException(
                'Trop de codes erronés. Réessayez dans 15 minutes.',
                429,
                null,
                ['Retry-After' => (string) ($mfaUserLimit['retryAfterSec'] ?? 900)]
            );
        }

        $stmt = $pdo->prepare('SELECT * FROM users WHERE id = ? LIMIT 1');
        $stmt->execute([$challenge['userId']]);
        $user = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!is_array($user) || empty($user['totp_enabled']) || empty($user['totp_secret'])) {
            throw new HttpException('MFA non configuré sur ce compte', 400);
        }

        $secret = Totp::decryptSecret((string) $user['totp_secret']);
        if ($secret === null || !Totp::verifyCode($secret, $code)) {
            RateLimit::recordFailure('mfa:ip:' . $ip);
            RateLimit::recordFailure($mfaUserKey);
            Audit::log($req, [
                'userId' => (int) $user['id'],
                'username' => (string) $user['username'],
                'action' => 'LOGIN_FAILED',
                'success' => false,
                'detail' => 'Code MFA invalide',
            ]);
            throw new HttpException('Code à 6 chiffres invalide', 401);
        }

        $username = (string) $user['username'];
        RateLimit::clear('mfa:ip:' . $ip);
        RateLimit::clear($mfaUserKey);
        RateLimit::clear('ip:' . $ip);
        RateLimit::clear('user:' . $ip . ':' . $username);
        RateLimit::clear('account:' . $username);

        Session::create($req, (int) $user['id']);
        Audit::log($req, [
            'userId' => (int) $user['id'],
            'username' => $username,
            'action' => 'LOGIN_SUCCESS',
            'success' => true,
            'detail' => 'Mot de passe + MFA',
        ]);

        Response::json([
            'user' => Session::formatSafeUser($user),
        ]);
    }

    public static function mfaSetup(Request $req): never
    {
        $pdo = Database::require();
        $user = Session::requireAuth($req);

        $secret = Totp::generateSecret();
        $encrypted = Totp::encryptSecret($secret);
        $otpauthUrl = Totp::buildOtpAuthUri($user['username'], $secret);

        $stmt = $pdo->prepare('UPDATE users SET totp_secret = ?, totp_enabled = 0 WHERE id = ?');
        $stmt->execute([$encrypted, $user['id']]);

        Response::json([
            'secret' => $secret,
            'otpauthUrl' => $otpauthUrl,
        ]);
    }

    public static function mfaEnable(Request $req): never
    {
        $pdo = Database::require();
        $sessionUser = Session::requireAuth($req);

        $body = $req->json();
        $code = is_array($body) && isset($body['code']) && is_string($body['code'])
            ? trim($body['code'])
            : '';
        if (strlen($code) < 6 || strlen($code) > 12) {
            throw new HttpException('Code à 6 chiffres requis', 400);
        }

        $stmt = $pdo->prepare('SELECT totp_secret FROM users WHERE id = ? LIMIT 1');
        $stmt->execute([$sessionUser['id']]);
        $stored = $stmt->fetchColumn();

        if (!is_string($stored) || $stored === '') {
            throw new HttpException('Lancez d’abord la configuration MFA', 400);
        }

        $secret = Totp::decryptSecret($stored);
        if ($secret === null || !Totp::verifyCode($secret, $code)) {
            throw new HttpException('Code invalide — vérifiez l’heure de votre téléphone', 400);
        }

        $up = $pdo->prepare('UPDATE users SET totp_enabled = 1 WHERE id = ?');
        $up->execute([$sessionUser['id']]);

        Audit::log($req, [
            'userId' => $sessionUser['id'],
            'username' => $sessionUser['username'],
            'action' => 'MFA_ENABLED',
            'success' => true,
            'detail' => 'Double authentification TOTP activée',
        ]);

        Response::json(['ok' => true]);
    }

    public static function mfaDisable(Request $req): never
    {
        $pdo = Database::require();
        $sessionUser = Session::requireAuth($req);

        $body = $req->json();
        $password = is_array($body) && isset($body['password']) && is_string($body['password'])
            ? $body['password']
            : '';
        if (strlen($password) < 4 || strlen($password) > 128) {
            throw new HttpException('Mot de passe requis', 400);
        }

        $stmt = $pdo->prepare('SELECT password_hash FROM users WHERE id = ? LIMIT 1');
        $stmt->execute([$sessionUser['id']]);
        $storedHash = $stmt->fetchColumn();

        if (!is_string($storedHash) || !Password::verify($password, $storedHash)['valid']) {
            throw new HttpException('Mot de passe incorrect', 401);
        }

        $up = $pdo->prepare('UPDATE users SET totp_enabled = 0, totp_secret = NULL WHERE id = ?');
        $up->execute([$sessionUser['id']]);

        Audit::log($req, [
            'userId' => $sessionUser['id'],
            'username' => $sessionUser['username'],
            'action' => 'MFA_DISABLED',
            'success' => true,
            'detail' => 'Désactivée par l’utilisateur',
        ]);

        Response::json(['ok' => true]);
    }

    public static function logout(Request $req): never
    {
        $user = Session::getUser($req);
        Session::destroy($req);

        if ($user !== null) {
            Audit::log($req, [
                'userId' => $user['id'],
                'username' => $user['username'],
                'action' => 'LOGOUT',
                'success' => true,
            ]);
        }

        Response::json(['ok' => true]);
    }

    public static function me(Request $req): never
    {
        $user = Session::getUser($req);
        if ($user === null) {
            throw new HttpException('Non connecté', 401);
        }
        Response::json(['user' => $user]);
    }
}

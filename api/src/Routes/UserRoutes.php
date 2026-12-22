<?php

declare(strict_types=1);

namespace Nakama\Routes;

use Nakama\Auth\Audit;
use Nakama\Auth\Password;
use Nakama\Auth\Session;
use Nakama\Database;
use Nakama\HttpException;
use Nakama\Request;
use Nakama\Response;
use Nakama\Router;
use Nakama\Utils\Validation;
use PDO;

final class UserRoutes
{
    public static function register(Router $router): void
    {
        $router->get('/api/users', [self::class, 'listUsers']);
        $router->get('/api/users/audit', [self::class, 'listAudit']);
        $router->post('/api/users', [self::class, 'createUser']);
        $router->patch('/api/users/me', [self::class, 'updateSelf']);
        $router->patch('/api/users/:id', [self::class, 'updateUser']);
        $router->post('/api/users/:id/revoke-sessions', [self::class, 'revokeSessions']);
        $router->post('/api/users/:id/reset-mfa', [self::class, 'resetMfa']);
        $router->delete('/api/users/:id', [self::class, 'deleteUser']);
    }

    public static function listUsers(Request $req): never
    {
        Session::requireAuth($req);
        $pdo = Database::require();

        $stmt = $pdo->query('
            SELECT id, username, display_name, role, avatar_color, totp_enabled
            FROM users
            ORDER BY role ASC, display_name ASC
        ');
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

        $family = array_map([Session::class, 'formatSafeUser'], $rows);
        Response::json(['users' => $family]);
    }

    public static function listAudit(Request $req): never
    {
        Session::requireParent($req);
        $pdo = Database::require();

        $filter = $req->query('filter');
        $limitRaw = (int) ($req->query('limit', '40') ?? '40');
        $limit = ($limitRaw > 0 && $limitRaw <= 100) ? $limitRaw : 40;

        if ($filter === 'failures') {
            $stmt = $pdo->prepare('
                SELECT id, user_id, username, action, success, ip, user_agent, detail, created_at
                FROM auth_audit_logs
                WHERE success = 0
                ORDER BY created_at DESC, id DESC
                LIMIT ?
            ');
        } else {
            $stmt = $pdo->prepare('
                SELECT id, user_id, username, action, success, ip, user_agent, detail, created_at
                FROM auth_audit_logs
                ORDER BY created_at DESC, id DESC
                LIMIT ?
            ');
        }
        $stmt->bindValue(1, $limit, PDO::PARAM_INT);
        $stmt->execute();
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

        $logs = [];
        foreach ($rows as $r) {
            $logs[] = [
                'id' => (int) $r['id'],
                'username' => (string) $r['username'],
                'action' => (string) $r['action'],
                'success' => (bool) $r['success'],
                'ip' => (string) $r['ip'],
                'device' => Audit::summarizeUserAgent($r['user_agent'] !== null ? (string) $r['user_agent'] : null),
                'detail' => $r['detail'] !== null ? (string) $r['detail'] : null,
                'createdAt' => Validation::formatIsoDate($r['created_at']),
            ];
        }

        Response::json(['logs' => $logs]);
    }

    public static function createUser(Request $req): never
    {
        $actor = Session::requireParent($req);
        $pdo = Database::require();

        $body = $req->json();
        if (!is_array($body)) {
            throw new HttpException('Données invalides', 400);
        }

        $usernameRaw = isset($body['username']) && is_string($body['username']) ? trim($body['username']) : '';
        if (mb_strlen($usernameRaw) < 2) {
            throw new HttpException('Identifiant trop court (2 car. min)', 400);
        }
        if (mb_strlen($usernameRaw) > 64 || !preg_match('/^[\p{L}0-9_.-]+$/u', $usernameRaw)) {
            throw new HttpException("L'identifiant ne peut contenir que des lettres, chiffres, _, . ou -", 400);
        }

        $displayName = isset($body['displayName']) && is_string($body['displayName']) ? trim($body['displayName']) : '';
        if ($displayName === '' || mb_strlen($displayName) > 120) {
            throw new HttpException('Données invalides', 400);
        }

        $password = isset($body['password']) && is_string($body['password']) ? $body['password'] : '';
        if (strlen($password) < 6) {
            throw new HttpException('Mot de passe trop court (6 car. min)', 400);
        }
        if (strlen($password) > 128) {
            throw new HttpException('Données invalides', 400);
        }

        $role = isset($body['role']) && is_string($body['role']) ? $body['role'] : '';
        if (!in_array($role, ['PARENT', 'CHILD'], true)) {
            throw new HttpException('Données invalides', 400);
        }

        $avatarColor = isset($body['avatarColor']) && is_string($body['avatarColor'])
            ? $body['avatarColor']
            : ($role === 'PARENT' ? '#6366f1' : '#10b981');
        if (!preg_match('/^#[0-9a-fA-F]{6}$/', $avatarColor)) {
            throw new HttpException('Données invalides', 400);
        }

        $normalizedUsername = mb_strtolower($usernameRaw, 'UTF-8');
        $chk = $pdo->prepare('SELECT id FROM users WHERE username = ? LIMIT 1');
        $chk->execute([$normalizedUsername]);
        if ($chk->fetchColumn() !== false) {
            throw new HttpException('Cet identifiant existe déjà', 409);
        }

        $passwordHash = Password::hash($password);
        $ins = $pdo->prepare('
            INSERT INTO users (username, display_name, password_hash, role, avatar_color)
            VALUES (?, ?, ?, ?, ?)
        ');
        $ins->execute([$normalizedUsername, $displayName, $passwordHash, $role, $avatarColor]);
        $newId = (int) $pdo->lastInsertId();

        Audit::log($req, [
            'userId' => $actor['id'],
            'username' => $actor['username'],
            'action' => 'USER_CREATED',
            'success' => true,
            'detail' => sprintf('Compte @%s (%s)', $normalizedUsername, $role),
        ]);

        Response::json([
            'user' => [
                'id' => $newId,
                'username' => $normalizedUsername,
                'displayName' => $displayName,
                'role' => $role,
                'avatarColor' => $avatarColor,
                'totpEnabled' => false,
            ],
        ], 201);
    }

    public static function updateSelf(Request $req): never
    {
        $user = Session::requireAuth($req);
        $pdo = Database::require();

        $body = $req->json();
        if (!is_array($body)) {
            throw new HttpException('Données invalides', 400);
        }

        $sets = [];
        $params = [];
        $passwordChanged = false;

        if (array_key_exists('displayName', $body) && $body['displayName'] !== null) {
            if (!is_string($body['displayName'])) {
                throw new HttpException('Données invalides', 400);
            }
            $dn = trim($body['displayName']);
            if ($dn === '' || mb_strlen($dn) > 120) {
                throw new HttpException('Données invalides', 400);
            }
            $sets[] = 'display_name = ?';
            $params[] = $dn;
        }

        if (array_key_exists('avatarColor', $body) && $body['avatarColor'] !== null) {
            if (!is_string($body['avatarColor']) || !preg_match('/^#[0-9a-fA-F]{6}$/', $body['avatarColor'])) {
                throw new HttpException('Données invalides', 400);
            }
            $sets[] = 'avatar_color = ?';
            $params[] = $body['avatarColor'];
        }

        if (array_key_exists('password', $body) && $body['password'] !== null && $body['password'] !== '') {
            if (!is_string($body['password']) || strlen($body['password']) < 6) {
                throw new HttpException('Mot de passe trop court (6 car. min)', 400);
            }
            if (strlen($body['password']) > 128) {
                throw new HttpException('Données invalides', 400);
            }
            $sets[] = 'password_hash = ?';
            $params[] = Password::hash($body['password']);
            $passwordChanged = true;
        }

        if (count($sets) > 0) {
            $params[] = $user['id'];
            $up = $pdo->prepare('UPDATE users SET ' . implode(', ', $sets) . ' WHERE id = ?');
            $up->execute($params);

            if ($passwordChanged) {
                Audit::log($req, [
                    'userId' => $user['id'],
                    'username' => $user['username'],
                    'action' => 'PASSWORD_CHANGED',
                    'success' => true,
                    'detail' => 'Modifié depuis Mon profil',
                ]);
            }
        }

        $sel = $pdo->prepare('
            SELECT id, username, display_name, role, avatar_color, totp_enabled
            FROM users WHERE id = ? LIMIT 1
        ');
        $sel->execute([$user['id']]);
        $updated = $sel->fetch(PDO::FETCH_ASSOC);

        Response::json([
            'user' => is_array($updated) ? Session::formatSafeUser($updated) : $user,
        ]);
    }

    public static function updateUser(Request $req): never
    {
        $actor = Session::requireParent($req);
        $pdo = Database::require();

        $userId = $req->paramInt('id');
        if ($userId <= 0) {
            throw new HttpException('Identifiant utilisateur invalide', 400);
        }

        $exStmt = $pdo->prepare('SELECT id, username FROM users WHERE id = ? LIMIT 1');
        $exStmt->execute([$userId]);
        $existing = $exStmt->fetch(PDO::FETCH_ASSOC);
        if (!is_array($existing)) {
            throw new HttpException('Utilisateur introuvable', 404);
        }

        $body = $req->json();
        if (!is_array($body)) {
            throw new HttpException('Données invalides', 400);
        }

        $sets = [];
        $params = [];
        $passwordChanged = false;
        $roleChanged = false;

        if (array_key_exists('username', $body) && $body['username'] !== null) {
            if (!is_string($body['username'])) {
                throw new HttpException('Données invalides', 400);
            }
            $uRaw = trim($body['username']);
            if (mb_strlen($uRaw) < 2) {
                throw new HttpException('Identifiant trop court (2 car. min)', 400);
            }
            if (mb_strlen($uRaw) > 64 || !preg_match('/^[\p{L}0-9_.-]+$/u', $uRaw)) {
                throw new HttpException("L'identifiant ne peut contenir que des lettres, chiffres, _, . ou -", 400);
            }
            $norm = mb_strtolower($uRaw, 'UTF-8');
            $conf = $pdo->prepare('SELECT id FROM users WHERE username = ? AND id <> ? LIMIT 1');
            $conf->execute([$norm, $userId]);
            if ($conf->fetchColumn() !== false) {
                throw new HttpException('Cet identifiant est déjà utilisé', 409);
            }
            $sets[] = 'username = ?';
            $params[] = $norm;
        }

        if (array_key_exists('displayName', $body) && $body['displayName'] !== null) {
            if (!is_string($body['displayName'])) {
                throw new HttpException('Données invalides', 400);
            }
            $dn = trim($body['displayName']);
            if ($dn === '' || mb_strlen($dn) > 120) {
                throw new HttpException('Données invalides', 400);
            }
            $sets[] = 'display_name = ?';
            $params[] = $dn;
        }

        if (array_key_exists('password', $body) && $body['password'] !== null && $body['password'] !== '') {
            if (!is_string($body['password']) || strlen($body['password']) < 6) {
                throw new HttpException('Mot de passe trop court (6 car. min)', 400);
            }
            if (strlen($body['password']) > 128) {
                throw new HttpException('Données invalides', 400);
            }
            $sets[] = 'password_hash = ?';
            $params[] = Password::hash($body['password']);
            $passwordChanged = true;
        }

        if (array_key_exists('role', $body) && $body['role'] !== null) {
            if (!is_string($body['role']) || !in_array($body['role'], ['PARENT', 'CHILD'], true)) {
                throw new HttpException('Données invalides', 400);
            }
            $sets[] = 'role = ?';
            $params[] = $body['role'];
            $roleChanged = true;
        }

        if (array_key_exists('avatarColor', $body) && $body['avatarColor'] !== null) {
            if (!is_string($body['avatarColor']) || !preg_match('/^#[0-9a-fA-F]{6}$/', $body['avatarColor'])) {
                throw new HttpException('Données invalides', 400);
            }
            $sets[] = 'avatar_color = ?';
            $params[] = $body['avatarColor'];
        }

        if (count($sets) > 0) {
            $params[] = $userId;
            $up = $pdo->prepare('UPDATE users SET ' . implode(', ', $sets) . ' WHERE id = ?');
            $up->execute($params);

            if ($passwordChanged || $roleChanged) {
                Session::revokeUserSessions($userId);
            }
            if ($passwordChanged) {
                Audit::log($req, [
                    'userId' => $actor['id'],
                    'username' => $actor['username'],
                    'action' => 'PASSWORD_CHANGED',
                    'success' => true,
                    'detail' => 'Mot de passe réinitialisé pour @' . $existing['username'],
                ]);
            }
        }

        $sel = $pdo->prepare('
            SELECT id, username, display_name, role, avatar_color, totp_enabled
            FROM users WHERE id = ? LIMIT 1
        ');
        $sel->execute([$userId]);
        $updated = $sel->fetch(PDO::FETCH_ASSOC);

        Response::json([
            'user' => is_array($updated) ? Session::formatSafeUser($updated) : null,
        ]);
    }

    public static function revokeSessions(Request $req): never
    {
        $actor = Session::requireParent($req);
        $pdo = Database::get();

        $userId = $req->paramInt('id');
        if ($userId <= 0) {
            throw new HttpException('Identifiant utilisateur invalide', 400);
        }

        Session::revokeUserSessions($userId);

        $targetUsername = null;
        if ($pdo !== null) {
            $stmt = $pdo->prepare('SELECT username FROM users WHERE id = ? LIMIT 1');
            $stmt->execute([$userId]);
            $val = $stmt->fetchColumn();
            if (is_string($val)) {
                $targetUsername = $val;
            }
        }

        Audit::log($req, [
            'userId' => $actor['id'],
            'username' => $actor['username'],
            'action' => 'SESSIONS_REVOKED',
            'success' => true,
            'detail' => $targetUsername !== null
                ? ('Sessions révoquées pour @' . $targetUsername)
                : ('User #' . $userId),
        ]);

        Response::json(['ok' => true]);
    }

    public static function resetMfa(Request $req): never
    {
        $actor = Session::requireParent($req);
        $pdo = Database::require();

        $userId = $req->paramInt('id');
        if ($userId <= 0) {
            throw new HttpException('Identifiant utilisateur invalide', 400);
        }

        $stmt = $pdo->prepare('SELECT id, username FROM users WHERE id = ? LIMIT 1');
        $stmt->execute([$userId]);
        $target = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!is_array($target)) {
            throw new HttpException('Utilisateur introuvable', 404);
        }

        $up = $pdo->prepare('UPDATE users SET totp_enabled = 0, totp_secret = NULL WHERE id = ?');
        $up->execute([$userId]);

        Audit::log($req, [
            'userId' => $actor['id'],
            'username' => $actor['username'],
            'action' => 'MFA_RESET',
            'success' => true,
            'detail' => 'MFA réinitialisée pour @' . $target['username'],
        ]);

        Response::json(['ok' => true]);
    }

    public static function deleteUser(Request $req): never
    {
        $currentUser = Session::requireParent($req);
        $pdo = Database::require();

        $userId = $req->paramInt('id');
        if ($userId <= 0) {
            throw new HttpException('Identifiant utilisateur invalide', 400);
        }

        if ($currentUser['id'] === $userId) {
            throw new HttpException('Vous ne pouvez pas supprimer votre propre compte', 400);
        }

        $stmt = $pdo->prepare('SELECT id, username, role FROM users WHERE id = ? LIMIT 1');
        $stmt->execute([$userId]);
        $target = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!is_array($target)) {
            throw new HttpException('Utilisateur introuvable', 404);
        }

        if ($target['role'] === 'PARENT') {
            $parentCount = (int) $pdo->query("SELECT COUNT(*) FROM users WHERE role = 'PARENT'")->fetchColumn();
            if ($parentCount <= 1) {
                throw new HttpException('Impossible de supprimer le dernier compte Parent', 400);
            }
        }

        $del = $pdo->prepare('DELETE FROM users WHERE id = ?');
        $del->execute([$userId]);

        Audit::log($req, [
            'userId' => $currentUser['id'],
            'username' => $currentUser['username'],
            'action' => 'USER_DELETED',
            'success' => true,
            'detail' => 'Compte @' . $target['username'] . ' supprimé',
        ]);

        Response::json(['ok' => true]);
    }
}

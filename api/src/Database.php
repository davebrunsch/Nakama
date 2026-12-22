<?php

declare(strict_types=1);

namespace Nakama;

use PDO;
use PDOException;

final class Database
{
    private static ?PDO $pdo = null;
    private static ?string $lastError = null;
    private static bool $schemaChecked = false;

    /**
     * Parses either DATABASE_URL="mysql://user:pass@host:3306/dbname"
     * or discrete DB_HOST / DB_PORT / DB_NAME / DB_USER / DB_PASSWORD variables.
     *
     * @return array{dsn: string, user: string, pass: string, fingerprint: string}|null
     */
    public static function resolveConfig(): ?array
    {
        $url = Env::get('DATABASE_URL');
        if ($url !== null && trim($url) !== '') {
            return self::parseDatabaseUrl(trim($url));
        }

        $host = Env::get('DB_HOST');
        $name = Env::get('DB_NAME');
        $user = Env::get('DB_USER');
        if ($host !== null && $name !== null && $user !== null) {
            $port = (int) (Env::get('DB_PORT', '3306') ?? '3306');
            $pass = Env::get('DB_PASSWORD', '') ?? '';
            $dsn = sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4', $host, $port, $name);
            return [
                'dsn' => $dsn,
                'user' => $user,
                'pass' => $pass,
                'fingerprint' => substr(hash('sha256', $dsn . '|' . $user), 0, 16),
            ];
        }

        self::$lastError = 'DATABASE_URL manquant';
        return null;
    }

    /**
     * Robust parser for mysql:// URLs even when password contains special chars (@, :, #, %).
     *
     * @return array{dsn: string, user: string, pass: string, fingerprint: string}|null
     */
    public static function parseDatabaseUrl(string $url): ?array
    {
        if (!preg_match('#^mysql(?:2)?://(.+)$#i', $url, $m)) {
            self::$lastError = 'Format DATABASE_URL invalide (mysql:// attendu)';
            return null;
        }

        $rest = $m[1];
        $queryStr = '';
        $qPos = strpos($rest, '?');
        if ($qPos !== false) {
            $queryStr = substr($rest, $qPos + 1);
            $rest = substr($rest, 0, $qPos);
        }

        $slashPos = strpos($rest, '/');
        if ($slashPos === false) {
            self::$lastError = 'Nom de base manquant dans DATABASE_URL';
            return null;
        }

        $authority = substr($rest, 0, $slashPos);
        $dbName = rawurldecode(substr($rest, $slashPos + 1));
        if ($dbName === '') {
            self::$lastError = 'Nom de base vide dans DATABASE_URL';
            return null;
        }

        // Use strrpos('@') so an unencoded '@' in password still parses cleanly!
        $atPos = strrpos($authority, '@');
        if ($atPos === false) {
            $userInfo = '';
            $hostPort = $authority;
        } else {
            $userInfo = substr($authority, 0, $atPos);
            $hostPort = substr($authority, $atPos + 1);
        }

        $colonUser = strpos($userInfo, ':');
        if ($colonUser === false) {
            $user = rawurldecode($userInfo);
            $pass = '';
        } else {
            $user = rawurldecode(substr($userInfo, 0, $colonUser));
            $pass = rawurldecode(substr($userInfo, $colonUser + 1));
        }

        $port = 3306;
        $host = $hostPort;
        $colonHost = strrpos($hostPort, ':');
        if ($colonHost !== false && !str_ends_with($hostPort, ']')) {
            $maybePort = substr($hostPort, $colonHost + 1);
            if (ctype_digit($maybePort)) {
                $port = (int) $maybePort;
                $host = substr($hostPort, 0, $colonHost);
            }
        }

        $params = [];
        if ($queryStr !== '') {
            parse_str($queryStr, $params);
        }

        if (!empty($params['socket']) && is_string($params['socket'])) {
            $dsn = sprintf('mysql:unix_socket=%s;dbname=%s;charset=utf8mb4', $params['socket'], $dbName);
        } else {
            $dsn = sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4', $host, $port, $dbName);
        }

        return [
            'dsn' => $dsn,
            'user' => $user,
            'pass' => $pass,
            'fingerprint' => substr(hash('sha256', $dsn . '|' . $user), 0, 16),
        ];
    }

    public static function get(): ?PDO
    {
        if (self::$pdo !== null) {
            return self::$pdo;
        }

        $cfg = self::resolveConfig();
        if ($cfg === null) {
            return null;
        }

        try {
            self::$pdo = new PDO($cfg['dsn'], $cfg['user'], $cfg['pass'], [
                PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                PDO::ATTR_EMULATE_PREPARES => false,
                PDO::ATTR_STRINGIFY_FETCHES => false,
                PDO::ATTR_TIMEOUT => 5,
            ]);
            self::$pdo->exec("SET time_zone = '+00:00'");
            self::$lastError = null;

            if (!self::$schemaChecked) {
                self::$schemaChecked = true;
                Schema::ensureOnce(self::$pdo, $cfg['fingerprint']);
            }

            return self::$pdo;
        } catch (PDOException $e) {
            self::$lastError = $e->getMessage();
            error_log('Nakama DB connection error: ' . $e->getMessage());
            return null;
        }
    }

    public static function require(): PDO
    {
        $pdo = self::get();
        if ($pdo === null) {
            throw new HttpException('Base de données non configurée', 503);
        }
        return $pdo;
    }

    public static function checkConnection(): bool
    {
        $pdo = self::get();
        if ($pdo === null) {
            return false;
        }
        try {
            $pdo->query('SELECT 1');
            return true;
        } catch (\Throwable) {
            return false;
        }
    }

    public static function lastError(): ?string
    {
        return self::$lastError;
    }

    /**
     * Test helper to inject or reset PDO connection.
     */
    public static function setConnectionForTests(?PDO $pdo): void
    {
        self::$pdo = $pdo;
        self::$schemaChecked = $pdo !== null;
    }
}

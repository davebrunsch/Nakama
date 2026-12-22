<?php

declare(strict_types=1);

namespace Nakama;

final class Env
{
    private static bool $loaded = false;
    /** @var array<string, string> */
    private static array $vars = [];

    public static function load(?string $customPath = null): void
    {
        if (self::$loaded && $customPath === null) {
            return;
        }
        self::$loaded = true;

        $candidates = [];
        if ($customPath !== null) {
            $candidates[] = $customPath;
        } else {
            // 1. Web root (.env next to index.html and api/)
            $candidates[] = dirname(__DIR__, 2) . '/.env';
            // 2. Parent directory above web root (optional hardened placement on shared hosting)
            $candidates[] = dirname(__DIR__, 3) . '/.env';
        }

        foreach ($candidates as $file) {
            if (is_file($file) && is_readable($file)) {
                self::parseFile($file);
                break;
            }
        }
    }

    private static function parseFile(string $file): void
    {
        $lines = @file($file, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
        if (!is_array($lines)) {
            return;
        }

        foreach ($lines as $line) {
            $trimmed = trim($line);
            if ($trimmed === '' || str_starts_with($trimmed, '#')) {
                continue;
            }
            if (str_starts_with($trimmed, 'export ')) {
                $trimmed = trim(substr($trimmed, 7));
            }
            $eqPos = strpos($trimmed, '=');
            if ($eqPos === false) {
                continue;
            }

            $key = trim(substr($trimmed, 0, $eqPos));
            $val = trim(substr($trimmed, $eqPos + 1));
            if ($key === '') {
                continue;
            }

            if (
                (str_starts_with($val, '"') && str_ends_with($val, '"')) ||
                (str_starts_with($val, "'") && str_ends_with($val, "'"))
            ) {
                $quote = $val[0];
                $val = substr($val, 1, -1);
                if ($quote === '"') {
                    $val = stripcslashes($val);
                }
            } else {
                // Strip inline unquoted comments
                $commentPos = strpos($val, ' #');
                if ($commentPos !== false) {
                    $val = trim(substr($val, 0, $commentPos));
                }
            }

            self::$vars[$key] = $val;
        }
    }

    public static function get(string $key, ?string $default = null): ?string
    {
        self::load();

        $envVal = getenv($key);
        if ($envVal !== false && $envVal !== '') {
            return (string) $envVal;
        }
        if (isset($_ENV[$key]) && $_ENV[$key] !== '') {
            return (string) $_ENV[$key];
        }
        if (isset($_SERVER[$key]) && is_string($_SERVER[$key]) && $_SERVER[$key] !== '') {
            return $_SERVER[$key];
        }
        if (isset(self::$vars[$key]) && self::$vars[$key] !== '') {
            return self::$vars[$key];
        }

        return $default;
    }

    public static function isProduction(): bool
    {
        $env = strtolower(self::get('APP_ENV', self::get('NODE_ENV', 'production')) ?? 'production');
        return $env === 'production' || $env === 'prod';
    }
}

<?php

declare(strict_types=1);

namespace Nakama;

final class HttpException extends \RuntimeException
{
    /** @var array<string, mixed>|null */
    public ?array $details;
    /** @var array<string, string> */
    public array $headers;

    /**
     * @param array<string, mixed>|null $details
     * @param array<string, string> $headers
     */
    public function __construct(
        string $message,
        int $status = 400,
        ?array $details = null,
        array $headers = []
    ) {
        parent::__construct($message, $status);
        $this->details = $details;
        $this->headers = $headers;
    }
}

final class Request
{
    public string $method;
    public string $path;
    /** @var array<string, string> */
    public array $params = [];
    /** @var array<string, mixed>|null */
    public ?array $user = null;
    private ?string $rawBody;

    public function __construct(?string $method = null, ?string $path = null, ?string $rawBody = null)
    {
        $detectedMethod = strtoupper($method ?? ($_SERVER['REQUEST_METHOD'] ?? 'GET'));
        if ($detectedMethod === 'POST') {
            $override = $this->header('x-http-method-override');
            if ($override !== null) {
                $upper = strtoupper(trim($override));
                if (in_array($upper, ['PATCH', 'PUT', 'DELETE'], true)) {
                    $detectedMethod = $upper;
                }
            }
        }
        $this->method = $detectedMethod;

        if ($path !== null) {
            $cleanPath = $path;
        } else {
            $uri = $_SERVER['REQUEST_URI'] ?? '/';
            $qPos = strpos($uri, '?');
            $cleanPath = $qPos === false ? $uri : substr($uri, 0, $qPos);
        }

        // Normalize potential subfolder deployment if REQUEST_URI includes script base before /api
        $apiPos = strpos($cleanPath, '/api/');
        if ($apiPos !== false) {
            $cleanPath = substr($cleanPath, $apiPos);
        } elseif (str_ends_with($cleanPath, '/api')) {
            $cleanPath = '/api';
        }

        $this->path = rtrim($cleanPath, '/') ?: '/';
        $this->rawBody = $rawBody;
    }

    public function query(string $key, ?string $default = null): ?string
    {
        if (!isset($_GET[$key]) || !is_scalar($_GET[$key])) {
            return $default;
        }
        return (string) $_GET[$key];
    }

    public function param(string $key): string
    {
        return $this->params[$key] ?? '';
    }

    public function paramInt(string $key): int
    {
        $raw = $this->param($key);
        if (!preg_match('/^[1-9][0-9]*$/', $raw)) {
            return -1;
        }
        return (int) $raw;
    }

    /**
     * @return array<string, mixed>|null
     */
    public function json(): ?array
    {
        $raw = $this->rawBody ?? (string) file_get_contents('php://input');
        if (trim($raw) === '') {
            return null;
        }
        $decoded = json_decode($raw, true);
        return is_array($decoded) ? $decoded : null;
    }

    public function header(string $name): ?string
    {
        $lower = strtolower($name);
        $serverKey = 'HTTP_' . strtoupper(str_replace('-', '_', $lower));
        if (isset($_SERVER[$serverKey]) && is_string($_SERVER[$serverKey])) {
            return $_SERVER[$serverKey];
        }
        if ($lower === 'content-type' && isset($_SERVER['CONTENT_TYPE']) && is_string($_SERVER['CONTENT_TYPE'])) {
            return $_SERVER['CONTENT_TYPE'];
        }
        return null;
    }

    public function cookie(string $name): ?string
    {
        return isset($_COOKIE[$name]) && is_string($_COOKIE[$name]) ? $_COOKIE[$name] : null;
    }

    public function clientIp(): string
    {
        $forwarded = $this->header('x-forwarded-for');
        if ($forwarded !== null && $forwarded !== '') {
            $parts = explode(',', $forwarded);
            $first = trim($parts[0]);
            if ($first !== '') {
                return $first;
            }
        }
        $realIp = $this->header('x-real-ip');
        if ($realIp !== null && trim($realIp) !== '') {
            return trim($realIp);
        }
        $remote = $_SERVER['REMOTE_ADDR'] ?? '';
        return is_string($remote) && $remote !== '' ? $remote : 'unknown';
    }

    public function userAgent(): ?string
    {
        $ua = $this->header('user-agent');
        return ($ua !== null && $ua !== '') ? mb_substr($ua, 0, 255) : null;
    }

    public function isHttps(): bool
    {
        if (!empty($_SERVER['HTTPS']) && strtolower((string) $_SERVER['HTTPS']) !== 'off') {
            return true;
        }
        if (strtolower((string) $this->header('x-forwarded-proto')) === 'https') {
            return true;
        }
        if ((int) ($_SERVER['SERVER_PORT'] ?? 0) === 443) {
            return true;
        }
        return Env::isProduction();
    }
}

final class Response
{
    public static function sendSecurityHeaders(): void
    {
        if (headers_sent()) {
            return;
        }
        header('X-Content-Type-Options: nosniff');
        header('X-Frame-Options: SAMEORIGIN');
        header('Referrer-Policy: no-referrer');
        header('X-XSS-Protection: 0');
        header('Cross-Origin-Opener-Policy: same-origin');
        header('Cross-Origin-Resource-Policy: same-origin');
    }

    /**
     * @param mixed $data
     * @param array<string, string> $headers
     */
    public static function json(mixed $data, int $status = 200, array $headers = []): never
    {
        if (!headers_sent()) {
            self::sendSecurityHeaders();
            http_response_code($status);
            header('Content-Type: application/json; charset=utf-8');
            header('Cache-Control: no-store');
            foreach ($headers as $k => $v) {
                header($k . ': ' . $v);
            }
        }
        echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        exit;
    }
}

final class Router
{
    /**
     * @var array<int, array{method: string, regex: string, paramNames: array<int, string>, handler: callable}>
     */
    private array $routes = [];

    public function add(string $method, string $pattern, callable $handler): void
    {
        $normalized = rtrim($pattern, '/') ?: '/';
        $paramNames = [];
        $regex = preg_replace_callback(
            '/:([a-zA-Z][a-zA-Z0-9_]*)/',
            static function (array $m) use (&$paramNames): string {
                $paramNames[] = $m[1];
                return '([^/]+)';
            },
            $normalized
        );

        $this->routes[] = [
            'method' => strtoupper($method),
            'regex' => '#^' . $regex . '$#',
            'paramNames' => $paramNames,
            'handler' => $handler,
        ];
    }

    public function get(string $pattern, callable $handler): void
    {
        $this->add('GET', $pattern, $handler);
    }

    public function post(string $pattern, callable $handler): void
    {
        $this->add('POST', $pattern, $handler);
    }

    public function patch(string $pattern, callable $handler): void
    {
        $this->add('PATCH', $pattern, $handler);
    }

    public function delete(string $pattern, callable $handler): void
    {
        $this->add('DELETE', $pattern, $handler);
    }

    public function dispatch(Request $req): never
    {
        if ($req->method === 'OPTIONS') {
            Response::json(['ok' => true], 200);
        }

        try {
            foreach ($this->routes as $route) {
                if ($route['method'] !== $req->method) {
                    continue;
                }
                if (preg_match($route['regex'], $req->path, $matches)) {
                    array_shift($matches);
                    $params = [];
                    foreach ($route['paramNames'] as $i => $name) {
                        $params[$name] = rawurldecode($matches[$i] ?? '');
                    }
                    $req->params = $params;
                    ($route['handler'])($req);
                }
            }

            Response::json(['error' => 'Route API introuvable'], 404);
        } catch (HttpException $e) {
            $payload = ['error' => $e->getMessage()];
            if ($e->details !== null) {
                $payload['details'] = $e->details;
            }
            $code = $e->getCode() >= 400 && $e->getCode() < 600 ? $e->getCode() : 400;
            Response::json($payload, $code, $e->headers);
        } catch (\Throwable $e) {
            error_log('Nakama PHP API Error: ' . $e->getMessage());
            Response::json(['error' => 'Erreur interne du serveur'], 500);
        }
    }
}

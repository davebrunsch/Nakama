<?php

declare(strict_types=1);

/**
 * Local development router for PHP built-in server:
 *   php -S 127.0.0.1:3000 api/router.php
 *
 * Routes /api/* to api/index.php, serves built static assets from dist/ if present,
 * and falls back to dist/index.html for SPA routes (/ and /share/:token).
 */

$uri = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';

if ($uri === '/api' || str_starts_with($uri, '/api/')) {
    require __DIR__ . '/index.php';
    exit;
}

$distRoot = dirname(__DIR__) . '/dist';
$candidate = realpath($distRoot . $uri);
$realDist = realpath($distRoot);

if (
    $realDist !== false &&
    $candidate !== false &&
    str_starts_with($candidate, $realDist . DIRECTORY_SEPARATOR) &&
    is_file($candidate)
) {
    $ext = strtolower(pathinfo($candidate, PATHINFO_EXTENSION));
    $mimes = [
        'html' => 'text/html; charset=utf-8',
        'js' => 'application/javascript; charset=utf-8',
        'mjs' => 'application/javascript; charset=utf-8',
        'css' => 'text/css; charset=utf-8',
        'json' => 'application/json; charset=utf-8',
        'webmanifest' => 'application/manifest+json; charset=utf-8',
        'svg' => 'image/svg+xml',
        'png' => 'image/png',
        'webp' => 'image/webp',
        'ico' => 'image/x-icon',
        'woff2' => 'font/woff2',
    ];
    if (isset($mimes[$ext])) {
        header('Content-Type: ' . $mimes[$ext]);
    }
    readfile($candidate);
    exit;
}

$indexHtml = $distRoot . '/index.html';
if (is_file($indexHtml)) {
    header('Content-Type: text/html; charset=utf-8');
    readfile($indexHtml);
    exit;
}

header('Content-Type: text/plain; charset=utf-8');
echo 'Nakama PHP API server running. Use "npm run dev:client" in development or "npm run build" for production.';

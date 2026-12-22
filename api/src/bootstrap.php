<?php

declare(strict_types=1);

// Core HTTP primitives (HttpException, Request, Response, Router) share Http.php
require_once __DIR__ . '/Http.php';

// PSR-4 style zero-Composer autoloader for the Nakama\* namespace
spl_autoload_register(static function (string $class): void {
    $prefix = 'Nakama\\';
    if (!str_starts_with($class, $prefix)) {
        return;
    }
    $relative = substr($class, strlen($prefix));
    $file = __DIR__ . '/' . str_replace('\\', '/', $relative) . '.php';
    if (is_file($file)) {
        require_once $file;
    }
});

\Nakama\Env::load();

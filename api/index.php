<?php

declare(strict_types=1);

require_once __DIR__ . '/src/bootstrap.php';

use Nakama\Database;
use Nakama\Request;
use Nakama\Response;
use Nakama\Router;
use Nakama\Routes\AuthRoutes;
use Nakama\Routes\CatalogRoutes;
use Nakama\Routes\GiftRoutes;
use Nakama\Routes\LibraryRoutes;
use Nakama\Routes\LoanRoutes;
use Nakama\Routes\ScannerRoutes;
use Nakama\Routes\ShareRoutes;
use Nakama\Routes\StatsRoutes;
use Nakama\Routes\UserRoutes;

$router = new Router();

$router->get('/api/health', static function (Request $req): never {
    $dbOk = Database::checkConnection();
    Response::json([
        'ok' => true,
        'app' => 'Nakama',
        'php' => PHP_VERSION,
        'db' => $dbOk,
        'timestamp' => gmdate('Y-m-d\TH:i:s.000\Z'),
    ]);
});

AuthRoutes::register($router);
UserRoutes::register($router);
CatalogRoutes::register($router);
LibraryRoutes::register($router);
LoanRoutes::register($router);
ScannerRoutes::register($router);
GiftRoutes::register($router);
ShareRoutes::register($router);
StatsRoutes::register($router);

$router->dispatch(new Request());

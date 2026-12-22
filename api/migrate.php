<?php

declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('CLI only');
}

require_once __DIR__ . '/src/bootstrap.php';

use Nakama\Database;
use Nakama\Schema;

$pdo = Database::get();
if ($pdo === null) {
    fwrite(STDERR, 'Erreur de connexion MySQL/MariaDB : ' . (Database::lastError() ?? 'DATABASE_URL manquant') . PHP_EOL);
    exit(1);
}

Schema::ensure($pdo);
fwrite(STDOUT, "Schéma MySQL/MariaDB Nakama vérifié et à jour." . PHP_EOL);

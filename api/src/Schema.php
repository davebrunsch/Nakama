<?php

declare(strict_types=1);

namespace Nakama;

use PDO;

final class Schema
{
    private const SCHEMA_VERSION = 'php-v1';

    public static function ensureOnce(PDO $pdo, string $fingerprint): void
    {
        $lockFile = rtrim(sys_get_temp_dir(), DIRECTORY_SEPARATOR)
            . DIRECTORY_SEPARATOR
            . 'nakama_schema_' . self::SCHEMA_VERSION . '_' . $fingerprint . '.lock';

        if (is_file($lockFile)) {
            return;
        }

        self::ensure($pdo);
        @file_put_contents($lockFile, (string) time());
    }

    /**
     * Safely initializes all tables on a fresh MySQL/MariaDB database
     * and applies idempotent column/index upgrades on an existing Nakama database.
     */
    public static function ensure(PDO $pdo): void
    {
        try {
            // 1. Base tables (in foreign-key topological order)
            $pdo->exec("
                CREATE TABLE IF NOT EXISTS users (
                    id INT AUTO_INCREMENT PRIMARY KEY,
                    username VARCHAR(64) NOT NULL UNIQUE,
                    display_name VARCHAR(120) NOT NULL,
                    password_hash VARCHAR(255) NOT NULL,
                    role ENUM('PARENT', 'CHILD') NOT NULL,
                    avatar_color VARCHAR(32) NOT NULL DEFAULT '#6366f1',
                    totp_secret VARCHAR(255) NULL,
                    totp_enabled TINYINT(1) NOT NULL DEFAULT 0,
                    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            ");

            $pdo->exec("
                CREATE TABLE IF NOT EXISTS sessions (
                    token_hash VARCHAR(64) NOT NULL PRIMARY KEY,
                    user_id INT NOT NULL,
                    expires_at DATETIME NOT NULL,
                    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            ");

            $pdo->exec("
                CREATE TABLE IF NOT EXISTS series_catalog (
                    id INT AUTO_INCREMENT PRIMARY KEY,
                    anilist_id INT NULL UNIQUE,
                    title_fr VARCHAR(255) NOT NULL,
                    title_original VARCHAR(255) NULL,
                    synopsis TEXT NULL,
                    cover_url VARCHAR(512) NULL,
                    status_fr ENUM('ONGOING', 'FINISHED') NOT NULL DEFAULT 'ONGOING',
                    publisher_fr VARCHAR(120) NULL
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            ");

            $pdo->exec("
                CREATE TABLE IF NOT EXISTS child_series (
                    id INT AUTO_INCREMENT PRIMARY KEY,
                    child_id INT NOT NULL,
                    series_catalog_id INT NOT NULL,
                    custom_title_fr VARCHAR(255) NULL,
                    tracked_edition ENUM('CLASSIC', 'PERFECT', 'DOUBLE', 'COLOSSAL') NOT NULL DEFAULT 'CLASSIC',
                    total_volumes_edition_fr INT NOT NULL DEFAULT 0,
                    last_read_volume INT NOT NULL DEFAULT 0,
                    tracking_status ENUM('ACTIVE', 'PAUSED', 'COMPLETED') NOT NULL DEFAULT 'ACTIVE',
                    location ENUM('PAPA', 'MAMAN', 'SHARED') NOT NULL DEFAULT 'PAPA',
                    rating INT NULL,
                    review TEXT NULL,
                    CONSTRAINT fk_cs_child FOREIGN KEY (child_id) REFERENCES users(id) ON DELETE CASCADE,
                    CONSTRAINT fk_cs_catalog FOREIGN KEY (series_catalog_id) REFERENCES series_catalog(id) ON DELETE CASCADE
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            ");

            $pdo->exec("
                CREATE TABLE IF NOT EXISTS volumes (
                    id INT AUTO_INCREMENT PRIMARY KEY,
                    child_series_id INT NOT NULL,
                    category ENUM('MAIN', 'SPINOFF', 'GUIDEBOOK', 'NOVEL', 'BOXSET') NOT NULL DEFAULT 'MAIN',
                    volume_number INT NOT NULL,
                    volume_number_end INT NULL,
                    edition_variant ENUM('CLASSIC', 'COLLECTOR', 'PERFECT', 'DOUBLE') NOT NULL DEFAULT 'CLASSIC',
                    wanted_as_collector TINYINT(1) NOT NULL DEFAULT 0,
                    custom_title VARCHAR(255) NULL,
                    isbn13 VARCHAR(20) NULL,
                    cover_url VARCHAR(512) NULL,
                    notes TEXT NULL,
                    status ENUM('OWNED', 'MISSING', 'LOANED') NOT NULL DEFAULT 'MISSING',
                    is_read TINYINT(1) NOT NULL DEFAULT 0,
                    loaned_to_user_id INT NULL,
                    loaned_to_name VARCHAR(120) NULL,
                    loaned_at DATETIME NULL,
                    secret_gift_status ENUM('NONE', 'SPOTTED', 'BOUGHT_SECRET') NOT NULL DEFAULT 'NONE',
                    secret_bought_by_user_id INT NULL,
                    INDEX idx_volumes_isbn13 (isbn13),
                    INDEX idx_volumes_series_cat_num (child_series_id, category, volume_number),
                    CONSTRAINT fk_vol_series FOREIGN KEY (child_series_id) REFERENCES child_series(id) ON DELETE CASCADE,
                    CONSTRAINT fk_vol_loan_user FOREIGN KEY (loaned_to_user_id) REFERENCES users(id) ON DELETE SET NULL,
                    CONSTRAINT fk_vol_secret_user FOREIGN KEY (secret_bought_by_user_id) REFERENCES users(id) ON DELETE SET NULL
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            ");

            $pdo->exec("
                CREATE TABLE IF NOT EXISTS characters_catalog (
                    id INT AUTO_INCREMENT PRIMARY KEY,
                    series_catalog_id INT NOT NULL,
                    anilist_char_id INT NOT NULL,
                    name VARCHAR(160) NOT NULL,
                    image_url VARCHAR(512) NULL,
                    CONSTRAINT fk_char_series FOREIGN KEY (series_catalog_id) REFERENCES series_catalog(id) ON DELETE CASCADE
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            ");

            $pdo->exec("
                CREATE TABLE IF NOT EXISTS favorite_characters (
                    id INT AUTO_INCREMENT PRIMARY KEY,
                    child_series_id INT NOT NULL,
                    character_catalog_id INT NOT NULL,
                    `rank` INT NOT NULL,
                    UNIQUE INDEX uniq_fav_chars_rank (child_series_id, `rank`),
                    CONSTRAINT fk_fav_chars_series FOREIGN KEY (child_series_id) REFERENCES child_series(id) ON DELETE CASCADE,
                    CONSTRAINT fk_fav_chars_char FOREIGN KEY (character_catalog_id) REFERENCES characters_catalog(id) ON DELETE CASCADE
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            ");

            $pdo->exec("
                CREATE TABLE IF NOT EXISTS wishlist_items (
                    id INT AUTO_INCREMENT PRIMARY KEY,
                    child_id INT NOT NULL,
                    series_catalog_id INT NULL,
                    character_catalog_id INT NULL,
                    title VARCHAR(255) NOT NULL,
                    image_url VARCHAR(512) NULL,
                    child_notes TEXT NULL,
                    is_parent_secret TINYINT(1) NOT NULL DEFAULT 0,
                    gift_status ENUM('IDEA', 'SPOTTED', 'BOUGHT', 'GIFTED') NOT NULL DEFAULT 'IDEA',
                    handled_by_parent_id INT NULL,
                    estimated_price DOUBLE NULL,
                    merchant_url VARCHAR(512) NULL,
                    parent_notes TEXT NULL,
                    CONSTRAINT fk_wishlist_child FOREIGN KEY (child_id) REFERENCES users(id) ON DELETE CASCADE,
                    CONSTRAINT fk_wishlist_series FOREIGN KEY (series_catalog_id) REFERENCES series_catalog(id) ON DELETE SET NULL,
                    CONSTRAINT fk_wishlist_char FOREIGN KEY (character_catalog_id) REFERENCES characters_catalog(id) ON DELETE SET NULL,
                    CONSTRAINT fk_wishlist_parent FOREIGN KEY (handled_by_parent_id) REFERENCES users(id) ON DELETE SET NULL
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            ");

            $pdo->exec("
                CREATE TABLE IF NOT EXISTS share_links (
                    id INT AUTO_INCREMENT PRIMARY KEY,
                    token VARCHAR(64) NOT NULL UNIQUE,
                    child_id INT NOT NULL,
                    created_by_parent_id INT NOT NULL,
                    label VARCHAR(120) NOT NULL,
                    expires_at DATETIME NOT NULL,
                    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    CONSTRAINT fk_share_child FOREIGN KEY (child_id) REFERENCES users(id) ON DELETE CASCADE,
                    CONSTRAINT fk_share_parent FOREIGN KEY (created_by_parent_id) REFERENCES users(id) ON DELETE CASCADE
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            ");

            $pdo->exec("
                CREATE TABLE IF NOT EXISTS gift_reservations (
                    id INT AUTO_INCREMENT PRIMARY KEY,
                    share_link_id INT NOT NULL,
                    child_id INT NOT NULL,
                    item_type ENUM('VOLUME', 'WISHLIST') NOT NULL,
                    child_series_id INT NULL,
                    volume_number INT NULL,
                    wishlist_item_id INT NULL,
                    reserved_by_name VARCHAR(120) NOT NULL,
                    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    CONSTRAINT fk_res_share FOREIGN KEY (share_link_id) REFERENCES share_links(id) ON DELETE CASCADE,
                    CONSTRAINT fk_res_child FOREIGN KEY (child_id) REFERENCES users(id) ON DELETE CASCADE,
                    CONSTRAINT fk_res_series FOREIGN KEY (child_series_id) REFERENCES child_series(id) ON DELETE CASCADE,
                    CONSTRAINT fk_res_wishlist FOREIGN KEY (wishlist_item_id) REFERENCES wishlist_items(id) ON DELETE CASCADE
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            ");

            $pdo->exec("
                CREATE TABLE IF NOT EXISTS isbn_cache (
                    isbn13 VARCHAR(20) NOT NULL PRIMARY KEY,
                    title VARCHAR(255) NULL,
                    publisher VARCHAR(120) NULL,
                    cover_url VARCHAR(512) NULL,
                    detected_series_title VARCHAR(255) NULL,
                    detected_volume_number INT NULL,
                    detected_variant ENUM('CLASSIC', 'COLLECTOR', 'PERFECT', 'DOUBLE') NOT NULL DEFAULT 'CLASSIC',
                    source VARCHAR(32) NOT NULL DEFAULT 'unknown',
                    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            ");

            $pdo->exec("
                CREATE TABLE IF NOT EXISTS auth_audit_logs (
                    id INT AUTO_INCREMENT PRIMARY KEY,
                    user_id INT NULL,
                    username VARCHAR(64) NOT NULL,
                    action VARCHAR(40) NOT NULL,
                    success TINYINT(1) NOT NULL DEFAULT 1,
                    ip VARCHAR(64) NOT NULL,
                    user_agent VARCHAR(255) NULL,
                    detail VARCHAR(255) NULL,
                    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    INDEX idx_audit_created_at (created_at),
                    CONSTRAINT fk_audit_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            ");

            // Stateless PHP-FPM persistent rate-limiting table
            $pdo->exec("
                CREATE TABLE IF NOT EXISTS auth_rate_limits (
                    rate_key VARCHAR(160) NOT NULL PRIMARY KEY,
                    attempts INT NOT NULL DEFAULT 1,
                    reset_at DATETIME NOT NULL,
                    INDEX idx_rate_reset_at (reset_at)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            ");

            // 2. Idempotent column & index migrations for older existing tables
            if (!self::columnExists($pdo, 'child_series', 'custom_title_fr')) {
                $pdo->exec('ALTER TABLE child_series ADD COLUMN custom_title_fr VARCHAR(255) NULL AFTER series_catalog_id');
            }
            if (!self::columnExists($pdo, 'child_series', 'rating')) {
                $pdo->exec('ALTER TABLE child_series ADD COLUMN rating INT NULL AFTER location');
            }
            if (!self::columnExists($pdo, 'child_series', 'review')) {
                $pdo->exec('ALTER TABLE child_series ADD COLUMN review TEXT NULL AFTER rating');
            }
            if (!self::columnExists($pdo, 'volumes', 'is_read')) {
                $pdo->exec('ALTER TABLE volumes ADD COLUMN is_read TINYINT(1) NOT NULL DEFAULT 0 AFTER status');
                $pdo->exec("
                    UPDATE volumes v
                    INNER JOIN child_series cs ON cs.id = v.child_series_id
                    SET v.is_read = 1
                    WHERE v.category = 'MAIN'
                      AND cs.last_read_volume > 0
                      AND v.volume_number <= cs.last_read_volume
                ");
            }
            if (!self::columnExists($pdo, 'users', 'totp_secret')) {
                $pdo->exec('ALTER TABLE users ADD COLUMN totp_secret VARCHAR(255) NULL AFTER avatar_color');
            }
            if (!self::columnExists($pdo, 'users', 'totp_enabled')) {
                $pdo->exec('ALTER TABLE users ADD COLUMN totp_enabled TINYINT(1) NOT NULL DEFAULT 0 AFTER totp_secret');
            }

            if (!self::indexExists($pdo, 'volumes', 'idx_volumes_isbn13')) {
                $pdo->exec('CREATE INDEX idx_volumes_isbn13 ON volumes (isbn13)');
            }
            if (!self::indexExists($pdo, 'volumes', 'idx_volumes_series_cat_num')) {
                $pdo->exec('CREATE INDEX idx_volumes_series_cat_num ON volumes (child_series_id, category, volume_number)');
            }
            if (!self::indexExists($pdo, 'favorite_characters', 'uniq_fav_chars_rank')) {
                try {
                    $pdo->exec('CREATE UNIQUE INDEX uniq_fav_chars_rank ON favorite_characters (child_series_id, `rank`)');
                } catch (\Throwable) {
                    // Ignore if legacy duplicate ranks exist
                }
            }
        } catch (\Throwable $e) {
            error_log('Nakama Schema::ensure warning: ' . $e->getMessage());
        }
    }

    private static function columnExists(PDO $pdo, string $table, string $column): bool
    {
        $stmt = $pdo->prepare('
            SELECT 1 FROM information_schema.COLUMNS
            WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?
            LIMIT 1
        ');
        $stmt->execute([$table, $column]);
        return $stmt->fetchColumn() !== false;
    }

    private static function indexExists(PDO $pdo, string $table, string $index): bool
    {
        $stmt = $pdo->prepare('
            SELECT 1 FROM information_schema.STATISTICS
            WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?
            LIMIT 1
        ');
        $stmt->execute([$table, $index]);
        return $stmt->fetchColumn() !== false;
    }
}

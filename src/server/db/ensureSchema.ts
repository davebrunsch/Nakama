import mysql from 'mysql2/promise';
import { getPool } from './index';

export async function ensurePhase5Schema(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) return;

  let conn: mysql.Connection | null = null;
  try {
    conn = await mysql.createConnection(databaseUrl);

    await conn.query(`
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
      )
    `);

    await conn.query(`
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
      )
    `);
  } catch (err) {
    console.error('ensurePhase5Schema warning:', err instanceof Error ? err.message : err);
  } finally {
    if (conn) {
      await conn.end().catch(() => {});
    }
  }
}

async function columnExists(
  pool: mysql.Pool,
  tableName: string,
  columnName: string,
): Promise<boolean> {
  const [rows] = await pool.query<mysql.RowDataPacket[]>(
    `SELECT 1 FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?
     LIMIT 1`,
    [tableName, columnName],
  );
  return rows.length > 0;
}

async function indexExists(
  pool: mysql.Pool,
  tableName: string,
  indexName: string,
): Promise<boolean> {
  const [rows] = await pool.query<mysql.RowDataPacket[]>(
    `SELECT 1 FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?
     LIMIT 1`,
    [tableName, indexName],
  );
  return rows.length > 0;
}

/**
 * Safely and idempotently adds new columns, indexes, and tables without
 * touching or truncating existing data (avoids drizzle-kit MariaDB int(11) issues).
 */
export async function ensureSchema(): Promise<void> {
  const pool = getPool();
  if (!pool) return;

  try {
    if (!(await columnExists(pool, 'child_series', 'custom_title_fr'))) {
      await pool.query(
        `ALTER TABLE child_series ADD COLUMN custom_title_fr VARCHAR(255) NULL AFTER series_catalog_id`,
      );
    }
    if (!(await columnExists(pool, 'child_series', 'rating'))) {
      await pool.query(`ALTER TABLE child_series ADD COLUMN rating INT NULL AFTER location`);
    }
    if (!(await columnExists(pool, 'child_series', 'review'))) {
      await pool.query(`ALTER TABLE child_series ADD COLUMN review TEXT NULL AFTER rating`);
    }
    if (!(await columnExists(pool, 'volumes', 'is_read'))) {
      await pool.query(
        `ALTER TABLE volumes ADD COLUMN is_read TINYINT(1) NOT NULL DEFAULT 0 AFTER status`,
      );
      await pool.query(`
        UPDATE volumes v
        INNER JOIN child_series cs ON cs.id = v.child_series_id
        SET v.is_read = 1
        WHERE v.category = 'MAIN'
          AND cs.last_read_volume > 0
          AND v.volume_number <= cs.last_read_volume
      `);
    }

    if (!(await indexExists(pool, 'volumes', 'idx_volumes_isbn13'))) {
      await pool.query(`CREATE INDEX idx_volumes_isbn13 ON volumes (isbn13)`);
    }
    if (!(await indexExists(pool, 'volumes', 'idx_volumes_series_cat_num'))) {
      await pool.query(
        `CREATE INDEX idx_volumes_series_cat_num ON volumes (child_series_id, category, volume_number)`,
      );
    }
    if (!(await indexExists(pool, 'favorite_characters', 'uniq_fav_chars_rank'))) {
      await pool.query(
        `CREATE UNIQUE INDEX uniq_fav_chars_rank ON favorite_characters (child_series_id, \`rank\`)`,
      ).catch(() => {
        // Ignore if duplicate ranks already exist in legacy data
      });
    }

    if (!(await columnExists(pool, 'users', 'totp_secret'))) {
      await pool.query(
        `ALTER TABLE users ADD COLUMN totp_secret VARCHAR(255) NULL AFTER avatar_color`,
      );
    }
    if (!(await columnExists(pool, 'users', 'totp_enabled'))) {
      await pool.query(
        `ALTER TABLE users ADD COLUMN totp_enabled TINYINT(1) NOT NULL DEFAULT 0 AFTER totp_secret`,
      );
    }

    await pool.query(`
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
      )
    `);

    await pool.query(`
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
      )
    `);
  } catch (err) {
    console.error('ensureSchema warning:', err);
  }
}

import mysql from 'mysql2/promise';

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

import { drizzle, type MySql2Database } from 'drizzle-orm/mysql2';
import mysql from 'mysql2/promise';
import * as schema from './schema';

export type DbClient = MySql2Database<typeof schema>;

let pool: mysql.Pool | null = null;
let dbInstance: DbClient | null = null;

export function getDb(): DbClient | null {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    return null;
  }

  if (!pool) {
    pool = mysql.createPool({
      uri: databaseUrl,
      waitForConnections: true,
      connectionLimit: 10,
      queueLimit: 0,
    });
    dbInstance = drizzle(pool, { schema, mode: 'default' });
  }

  return dbInstance;
}

export function getPool(): mysql.Pool | null {
  getDb();
  return pool;
}

export async function checkDbConnection(): Promise<boolean> {
  const db = getDb();
  if (!db || !pool) return false;
  try {
    await pool.query('SELECT 1');
    return true;
  } catch {
    return false;
  }
}

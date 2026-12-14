import crypto from 'node:crypto';
import { and, eq, gt } from 'drizzle-orm';
import type { Context, MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { getDb } from '../db';
import { sessions, users, type UserRole } from '../db/schema';

export const SESSION_COOKIE_NAME = 'nakama_session';
const SESSION_TTL_DAYS = 30;

export interface SafeUser {
  id: number;
  username: string;
  displayName: string;
  role: UserRole;
  avatarColor: string;
}

export interface AuthEnv {
  Variables: {
    user: SafeUser;
  };
}

function hashToken(token: string): string {
  const secret = process.env.SESSION_SECRET ?? 'dev-insecure-secret-change-me';
  return crypto.createHmac('sha256', secret).update(token).digest('hex');
}

export async function createSession(c: Context, userId: number): Promise<void> {
  const db = getDb();
  if (!db) throw new Error('Database not configured');

  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);

  await db.insert(sessions).values({
    tokenHash,
    userId,
    expiresAt,
  });

  setCookie(c, SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: 'Lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: SESSION_TTL_DAYS * 24 * 60 * 60,
  });
}

export async function destroySession(c: Context): Promise<void> {
  const rawToken = getCookie(c, SESSION_COOKIE_NAME);
  deleteCookie(c, SESSION_COOKIE_NAME, { path: '/' });

  if (!rawToken) return;
  const db = getDb();
  if (!db) return;

  const tokenHash = hashToken(rawToken);
  await db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
}

export async function getSessionUser(c: Context): Promise<SafeUser | null> {
  const rawToken = getCookie(c, SESSION_COOKIE_NAME);
  if (!rawToken) return null;

  const db = getDb();
  if (!db) return null;

  const tokenHash = hashToken(rawToken);
  const rows = await db
    .select({
      id: users.id,
      username: users.username,
      displayName: users.displayName,
      role: users.role,
      avatarColor: users.avatarColor,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, new Date())))
    .limit(1);

  return rows[0] ?? null;
}

export const requireAuth: MiddlewareHandler<AuthEnv> = async (c, next) => {
  const user = await getSessionUser(c);
  if (!user) {
    return c.json({ error: 'Authentification requise' }, 401);
  }
  c.set('user', user);
  await next();
};

export const requireParent: MiddlewareHandler<AuthEnv> = async (c, next) => {
  const user = c.get('user');
  if (!user || user.role !== 'PARENT') {
    return c.json({ error: 'Accès réservé aux parents' }, 403);
  }
  await next();
};

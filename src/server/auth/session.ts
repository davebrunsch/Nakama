import crypto from 'node:crypto';
import { and, eq, gt, lt } from 'drizzle-orm';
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
  totpEnabled: boolean;
}

export interface AuthEnv {
  Variables: {
    user: SafeUser;
  };
}

function getSessionSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (process.env.NODE_ENV === 'production' && (!secret || secret.length < 32)) {
    throw new Error('SESSION_SECRET manquant ou trop court (32+ caractères requis en production)');
  }
  return secret ?? 'dev-insecure-secret-change-me';
}

function hashToken(token: string): string {
  return crypto.createHmac('sha256', getSessionSecret()).update(token).digest('hex');
}

export async function revokeUserSessions(userId: number): Promise<void> {
  const db = getDb();
  if (!db) return;
  await db.delete(sessions).where(eq(sessions.userId, userId));
}

export async function createSession(c: Context, userId: number): Promise<void> {
  const db = getDb();
  if (!db) throw new Error('Database not configured');

  await db.delete(sessions).where(lt(sessions.expiresAt, new Date())).catch(() => {});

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
      totpEnabled: users.totpEnabled,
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

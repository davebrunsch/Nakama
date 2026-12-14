import { count, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { hashPassword, verifyPassword } from '../auth/password';
import {
  checkLoginRateLimit,
  clearLoginFailures,
  getClientIp,
  recordLoginFailure,
} from '../auth/rateLimit';
import { createSession, destroySession, getSessionUser } from '../auth/session';
import { getDb } from '../db';
import { users } from '../db/schema';

// Dummy scrypt hash used when username is not found to prevent user-enumeration timing attacks
const DUMMY_HASH =
  '00000000000000000000000000000000:00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000';

const loginSchema = z.object({
  username: z.string().trim().min(2).max(64),
  password: z.string().min(4).max(128),
});

const setupSchema = z.object({
  username: z.string().trim().min(2).max(64).regex(/^[\p{L}0-9_.-]+$/u),
  displayName: z.string().trim().min(1).max(120),
  password: z.string().min(8).max(128),
  avatarColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
});

export const authRoutes = new Hono();

authRoutes.get('/setup-status', async (c) => {
  const db = getDb();
  if (!db) {
    return c.json({ dbConfigured: false, needsSetup: false, reason: 'DATABASE_URL manquant' });
  }

  try {
    const [{ total }] = await db.select({ total: count() }).from(users);
    return c.json({ dbConfigured: true, needsSetup: total === 0 });
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'Erreur SQL inconnue';
    console.error('setup-status error:', reason);
    return c.json({ dbConfigured: false, needsSetup: false, reason });
  }
});

authRoutes.post('/setup', async (c) => {
  const db = getDb();
  if (!db) {
    return c.json({ error: 'Base de données non configurée' }, 503);
  }

  const [{ total }] = await db.select({ total: count() }).from(users);
  if (total > 0) {
    return c.json({ error: 'Initialisation déjà effectuée' }, 403);
  }

  const body = await c.req.json().catch(() => null);
  const parsed = setupSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Données invalides', details: parsed.error.flatten() }, 400);
  }

  const passwordHash = await hashPassword(parsed.data.password);
  const [result] = await db.insert(users).values({
    username: parsed.data.username.toLowerCase(),
    displayName: parsed.data.displayName,
    passwordHash,
    role: 'PARENT',
    avatarColor: parsed.data.avatarColor ?? '#6366f1',
  });

  const userId = result.insertId;
  await createSession(c, userId);

  return c.json(
    {
      user: {
        id: userId,
        username: parsed.data.username.toLowerCase(),
        displayName: parsed.data.displayName,
        role: 'PARENT' as const,
        avatarColor: parsed.data.avatarColor ?? '#6366f1',
      },
    },
    201,
  );
});

authRoutes.post('/login', async (c) => {
  const db = getDb();
  if (!db) {
    return c.json({ error: 'Base de données non configurée' }, 503);
  }

  const ip = getClientIp(c);
  const ipLimit = checkLoginRateLimit(`ip:${ip}`);
  if (!ipLimit.allowed) {
    c.header('Retry-After', String(ipLimit.retryAfterSec ?? 900));
    return c.json(
      { error: 'Trop de tentatives. Réessayez dans quelques minutes.' },
      429,
    );
  }

  const body = await c.req.json().catch(() => null);
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Identifiants invalides' }, 400);
  }

  const normalizedUsername = parsed.data.username.toLowerCase();
  const userKey = `user:${ip}:${normalizedUsername}`;
  const userLimit = checkLoginRateLimit(userKey);
  if (!userLimit.allowed) {
    c.header('Retry-After', String(userLimit.retryAfterSec ?? 900));
    return c.json(
      { error: 'Trop de tentatives. Réessayez dans quelques minutes.' },
      429,
    );
  }

  const rows = await db
    .select()
    .from(users)
    .where(eq(users.username, normalizedUsername))
    .limit(1);

  const user = rows[0];
  if (!user) {
    await verifyPassword(parsed.data.password, DUMMY_HASH);
    recordLoginFailure(`ip:${ip}`);
    recordLoginFailure(userKey);
    return c.json({ error: 'Identifiant ou mot de passe incorrect' }, 401);
  }

  const valid = await verifyPassword(parsed.data.password, user.passwordHash);
  if (!valid) {
    recordLoginFailure(`ip:${ip}`);
    recordLoginFailure(userKey);
    return c.json({ error: 'Identifiant ou mot de passe incorrect' }, 401);
  }

  clearLoginFailures(`ip:${ip}`);
  clearLoginFailures(userKey);
  await createSession(c, user.id);

  return c.json({
    user: {
      id: user.id,
      username: user.username,
      displayName: user.displayName,
      role: user.role,
      avatarColor: user.avatarColor,
    },
  });
});

authRoutes.post('/logout', async (c) => {
  await destroySession(c);
  return c.json({ ok: true });
});

authRoutes.get('/me', async (c) => {
  const user = await getSessionUser(c);
  if (!user) {
    return c.json({ error: 'Non connecté' }, 401);
  }
  return c.json({ user });
});

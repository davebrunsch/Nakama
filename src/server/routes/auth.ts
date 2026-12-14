import { count, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import QRCode from 'qrcode';
import { z } from 'zod';
import { logAuditEvent } from '../auth/audit';
import { hashPassword, verifyPassword } from '../auth/password';
import {
  checkLoginRateLimit,
  clearLoginFailures,
  getClientIp,
  recordLoginFailure,
} from '../auth/rateLimit';
import { createSession, destroySession, getSessionUser } from '../auth/session';
import {
  buildOtpAuthUri,
  createMfaChallengeToken,
  decryptTotpSecret,
  encryptTotpSecret,
  generateTotpSecret,
  verifyMfaChallengeToken,
  verifyTotpCode,
} from '../auth/totp';
import { getDb } from '../db';
import { users } from '../db/schema';

// Dummy scrypt hash used when username is not found to prevent user-enumeration timing attacks
const DUMMY_HASH =
  '00000000000000000000000000000000:00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000';

const loginSchema = z.object({
  username: z.string().trim().min(2).max(64),
  password: z.string().min(4).max(128),
});

const mfaVerifySchema = z.object({
  mfaToken: z.string().min(10).max(512),
  code: z.string().trim().min(6).max(12),
});

const mfaEnableSchema = z.object({
  code: z.string().trim().min(6).max(12),
});

const mfaDisableSchema = z.object({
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

  const username = parsed.data.username.toLowerCase();
  const passwordHash = await hashPassword(parsed.data.password);
  const [result] = await db.insert(users).values({
    username,
    displayName: parsed.data.displayName,
    passwordHash,
    role: 'PARENT',
    avatarColor: parsed.data.avatarColor ?? '#6366f1',
  });

  const userId = result.insertId;
  await createSession(c, userId);
  await logAuditEvent(c, {
    userId,
    username,
    action: 'USER_CREATED',
    success: true,
    detail: 'Compte Parent initial',
  });

  return c.json(
    {
      user: {
        id: userId,
        username,
        displayName: parsed.data.displayName,
        role: 'PARENT' as const,
        avatarColor: parsed.data.avatarColor ?? '#6366f1',
        totpEnabled: false,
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
  const ipLimit = checkLoginRateLimit(`ip:${ip}`, 10);
  if (!ipLimit.allowed) {
    await logAuditEvent(c, {
      username: 'unknown',
      action: 'LOGIN_RATE_LIMITED',
      success: false,
      detail: 'Blocage IP (trop de tentatives)',
    });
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
  const accountKey = `account:${normalizedUsername}`;

  const userLimit = checkLoginRateLimit(userKey, 8);
  const accountLimit = checkLoginRateLimit(accountKey, 15);
  if (!userLimit.allowed || !accountLimit.allowed) {
    await logAuditEvent(c, {
      username: normalizedUsername,
      action: 'LOGIN_RATE_LIMITED',
      success: false,
      detail: !accountLimit.allowed
        ? 'Blocage compte (multi-IP)'
        : 'Blocage identifiant',
    });
    c.header('Retry-After', String(userLimit.retryAfterSec ?? accountLimit.retryAfterSec ?? 900));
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
    recordLoginFailure(accountKey);
    await logAuditEvent(c, {
      username: normalizedUsername,
      action: 'LOGIN_FAILED',
      success: false,
      detail: 'Compte inconnu',
    });
    return c.json({ error: 'Identifiant ou mot de passe incorrect' }, 401);
  }

  const valid = await verifyPassword(parsed.data.password, user.passwordHash);
  if (!valid) {
    recordLoginFailure(`ip:${ip}`);
    recordLoginFailure(userKey);
    recordLoginFailure(accountKey);
    await logAuditEvent(c, {
      userId: user.id,
      username: user.username,
      action: 'LOGIN_FAILED',
      success: false,
      detail: 'Mot de passe incorrect',
    });
    return c.json({ error: 'Identifiant ou mot de passe incorrect' }, 401);
  }

  if (user.totpEnabled && user.totpSecret) {
    const mfaToken = createMfaChallengeToken(user.id);
    return c.json({
      mfaRequired: true,
      mfaToken,
      displayName: user.displayName,
    });
  }

  clearLoginFailures(`ip:${ip}`);
  clearLoginFailures(userKey);
  clearLoginFailures(accountKey);
  await createSession(c, user.id);
  await logAuditEvent(c, {
    userId: user.id,
    username: user.username,
    action: 'LOGIN_SUCCESS',
    success: true,
    detail: 'Mot de passe',
  });

  return c.json({
    user: {
      id: user.id,
      username: user.username,
      displayName: user.displayName,
      role: user.role,
      avatarColor: user.avatarColor,
      totpEnabled: Boolean(user.totpEnabled),
    },
  });
});

authRoutes.post('/login/mfa', async (c) => {
  const db = getDb();
  if (!db) {
    return c.json({ error: 'Base de données non configurée' }, 503);
  }

  const ip = getClientIp(c);
  const mfaIpLimit = checkLoginRateLimit(`mfa:ip:${ip}`, 8);
  if (!mfaIpLimit.allowed) {
    c.header('Retry-After', String(mfaIpLimit.retryAfterSec ?? 900));
    return c.json({ error: 'Trop de tentatives MFA. Réessayez plus tard.' }, 429);
  }

  const body = await c.req.json().catch(() => null);
  const parsed = mfaVerifySchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Code à 6 chiffres requis' }, 400);
  }

  const challenge = verifyMfaChallengeToken(parsed.data.mfaToken);
  if (!challenge) {
    return c.json({ error: 'Session de vérification expirée, reconnectez-vous.' }, 401);
  }

  const mfaUserKey = `mfa:user:${challenge.userId}`;
  const mfaUserLimit = checkLoginRateLimit(mfaUserKey, 5);
  if (!mfaUserLimit.allowed) {
    c.header('Retry-After', String(mfaUserLimit.retryAfterSec ?? 900));
    return c.json({ error: 'Trop de codes erronés. Réessayez dans 15 minutes.' }, 429);
  }

  const rows = await db
    .select()
    .from(users)
    .where(eq(users.id, challenge.userId))
    .limit(1);

  const user = rows[0];
  if (!user || !user.totpEnabled || !user.totpSecret) {
    return c.json({ error: 'MFA non configuré sur ce compte' }, 400);
  }

  const secret = decryptTotpSecret(user.totpSecret);
  if (!secret || !verifyTotpCode(secret, parsed.data.code)) {
    recordLoginFailure(`mfa:ip:${ip}`);
    recordLoginFailure(mfaUserKey);
    await logAuditEvent(c, {
      userId: user.id,
      username: user.username,
      action: 'LOGIN_FAILED',
      success: false,
      detail: 'Code MFA invalide',
    });
    return c.json({ error: 'Code à 6 chiffres invalide' }, 401);
  }

  clearLoginFailures(`mfa:ip:${ip}`);
  clearLoginFailures(mfaUserKey);
  clearLoginFailures(`ip:${ip}`);
  clearLoginFailures(`user:${ip}:${user.username}`);
  clearLoginFailures(`account:${user.username}`);

  await createSession(c, user.id);
  await logAuditEvent(c, {
    userId: user.id,
    username: user.username,
    action: 'LOGIN_SUCCESS',
    success: true,
    detail: 'Mot de passe + MFA',
  });

  return c.json({
    user: {
      id: user.id,
      username: user.username,
      displayName: user.displayName,
      role: user.role,
      avatarColor: user.avatarColor,
      totpEnabled: true,
    },
  });
});

authRoutes.post('/mfa/setup', async (c) => {
  const db = getDb();
  if (!db) return c.json({ error: 'Base de données non configurée' }, 503);

  const user = await getSessionUser(c);
  if (!user) return c.json({ error: 'Authentification requise' }, 401);

  const secret = generateTotpSecret();
  const encrypted = encryptTotpSecret(secret);
  const otpauthUrl = buildOtpAuthUri(user.username, secret);
  const qrDataUrl = await QRCode.toDataURL(otpauthUrl, {
    width: 220,
    margin: 2,
    color: { dark: '#0f172a', light: '#ffffff' },
  });

  await db
    .update(users)
    .set({ totpSecret: encrypted, totpEnabled: false })
    .where(eq(users.id, user.id));

  return c.json({ secret, otpauthUrl, qrDataUrl });
});

authRoutes.post('/mfa/enable', async (c) => {
  const db = getDb();
  if (!db) return c.json({ error: 'Base de données non configurée' }, 503);

  const sessionUser = await getSessionUser(c);
  if (!sessionUser) return c.json({ error: 'Authentification requise' }, 401);

  const body = await c.req.json().catch(() => null);
  const parsed = mfaEnableSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: 'Code à 6 chiffres requis' }, 400);

  const rows = await db
    .select({ totpSecret: users.totpSecret })
    .from(users)
    .where(eq(users.id, sessionUser.id))
    .limit(1);

  const stored = rows[0]?.totpSecret;
  if (!stored) {
    return c.json({ error: 'Lancez d’abord la configuration MFA' }, 400);
  }

  const secret = decryptTotpSecret(stored);
  if (!secret || !verifyTotpCode(secret, parsed.data.code)) {
    return c.json({ error: 'Code invalide — vérifiez l’heure de votre téléphone' }, 400);
  }

  await db.update(users).set({ totpEnabled: true }).where(eq(users.id, sessionUser.id));
  await logAuditEvent(c, {
    userId: sessionUser.id,
    username: sessionUser.username,
    action: 'MFA_ENABLED',
    success: true,
    detail: 'Double authentification TOTP activée',
  });

  return c.json({ ok: true });
});

authRoutes.post('/mfa/disable', async (c) => {
  const db = getDb();
  if (!db) return c.json({ error: 'Base de données non configurée' }, 503);

  const sessionUser = await getSessionUser(c);
  if (!sessionUser) return c.json({ error: 'Authentification requise' }, 401);

  const body = await c.req.json().catch(() => null);
  const parsed = mfaDisableSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: 'Mot de passe requis' }, 400);

  const rows = await db
    .select({ passwordHash: users.passwordHash })
    .from(users)
    .where(eq(users.id, sessionUser.id))
    .limit(1);

  if (!rows[0] || !(await verifyPassword(parsed.data.password, rows[0].passwordHash))) {
    return c.json({ error: 'Mot de passe incorrect' }, 401);
  }

  await db
    .update(users)
    .set({ totpEnabled: false, totpSecret: null })
    .where(eq(users.id, sessionUser.id));

  await logAuditEvent(c, {
    userId: sessionUser.id,
    username: sessionUser.username,
    action: 'MFA_DISABLED',
    success: true,
    detail: 'Désactivée par l’utilisateur',
  });

  return c.json({ ok: true });
});

authRoutes.post('/logout', async (c) => {
  const user = await getSessionUser(c);
  await destroySession(c);
  if (user) {
    await logAuditEvent(c, {
      userId: user.id,
      username: user.username,
      action: 'LOGOUT',
      success: true,
    });
  }
  return c.json({ ok: true });
});

authRoutes.get('/me', async (c) => {
  const user = await getSessionUser(c);
  if (!user) {
    return c.json({ error: 'Non connecté' }, 401);
  }
  return c.json({ user });
});


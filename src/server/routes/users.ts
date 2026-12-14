import { and, asc, desc, eq, ne } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { logAuditEvent, summarizeUserAgent } from '../auth/audit';
import { hashPassword } from '../auth/password';
import { requireAuth, requireParent, revokeUserSessions, type AuthEnv } from '../auth/session';
import { getDb } from '../db';
import { authAuditLogs, users } from '../db/schema';

const createUserSchema = z.object({
  username: z
    .string()
    .trim()
    .min(2, 'Identifiant trop court (2 car. min)')
    .max(64)
    .regex(/^[\p{L}0-9_.-]+$/u, "L'identifiant ne peut contenir que des lettres, chiffres, _, . ou -"),
  displayName: z.string().trim().min(1).max(120),
  password: z.string().min(6, 'Mot de passe trop court (6 car. min)').max(128),
  role: z.enum(['PARENT', 'CHILD']),
  avatarColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
});

export const userRoutes = new Hono<AuthEnv>();

userRoutes.use('*', requireAuth);

userRoutes.get('/', async (c) => {
  const db = getDb();
  if (!db) return c.json({ error: 'Base de données non configurée' }, 503);

  const family = await db
    .select({
      id: users.id,
      username: users.username,
      displayName: users.displayName,
      role: users.role,
      avatarColor: users.avatarColor,
      totpEnabled: users.totpEnabled,
    })
    .from(users)
    .orderBy(asc(users.role), asc(users.displayName));

  return c.json({ users: family });
});

userRoutes.get('/audit', requireParent, async (c) => {
  const db = getDb();
  if (!db) return c.json({ error: 'Base de données non configurée' }, 503);

  const filter = c.req.query('filter');
  const limitParam = Number(c.req.query('limit') ?? 40);
  const limit = Number.isInteger(limitParam) && limitParam > 0 && limitParam <= 100 ? limitParam : 40;

  const baseQuery = db
    .select({
      id: authAuditLogs.id,
      userId: authAuditLogs.userId,
      username: authAuditLogs.username,
      action: authAuditLogs.action,
      success: authAuditLogs.success,
      ip: authAuditLogs.ip,
      userAgent: authAuditLogs.userAgent,
      detail: authAuditLogs.detail,
      createdAt: authAuditLogs.createdAt,
    })
    .from(authAuditLogs);

  const rows =
    filter === 'failures'
      ? await baseQuery
          .where(eq(authAuditLogs.success, false))
          .orderBy(desc(authAuditLogs.createdAt))
          .limit(limit)
      : await baseQuery.orderBy(desc(authAuditLogs.createdAt)).limit(limit);

  return c.json({
    logs: rows.map((r) => ({
      id: r.id,
      username: r.username,
      action: r.action,
      success: Boolean(r.success),
      ip: r.ip,
      device: summarizeUserAgent(r.userAgent),
      detail: r.detail,
      createdAt: r.createdAt,
    })),
  });
});

userRoutes.post('/', requireParent, async (c) => {
  const db = getDb();
  if (!db) return c.json({ error: 'Base de données non configurée' }, 503);

  const actor = c.get('user');
  const body = await c.req.json().catch(() => null);
  const parsed = createUserSchema.safeParse(body);
  if (!parsed.success) {
    const firstErr = parsed.error.issues[0]?.message ?? 'Données invalides';
    return c.json({ error: firstErr, details: parsed.error.flatten() }, 400);
  }

  const normalizedUsername = parsed.data.username.toLowerCase();
  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.username, normalizedUsername))
    .limit(1);

  if (existing.length > 0) {
    return c.json({ error: 'Cet identifiant existe déjà' }, 409);
  }

  const passwordHash = await hashPassword(parsed.data.password);
  const avatarColor = parsed.data.avatarColor ?? (parsed.data.role === 'PARENT' ? '#6366f1' : '#10b981');

  const [result] = await db.insert(users).values({
    username: normalizedUsername,
    displayName: parsed.data.displayName,
    passwordHash,
    role: parsed.data.role,
    avatarColor,
  });

  await logAuditEvent(c, {
    userId: actor.id,
    username: actor.username,
    action: 'USER_CREATED',
    success: true,
    detail: `Compte @${normalizedUsername} (${parsed.data.role})`,
  });

  return c.json(
    {
      user: {
        id: result.insertId,
        username: normalizedUsername,
        displayName: parsed.data.displayName,
        role: parsed.data.role,
        avatarColor,
        totpEnabled: false,
      },
    },
    201,
  );
});

const updateUserSchema = z.object({
  username: z
    .string()
    .trim()
    .min(2, 'Identifiant trop court (2 car. min)')
    .max(64)
    .regex(/^[\p{L}0-9_.-]+$/u, "L'identifiant ne peut contenir que des lettres, chiffres, _, . ou -")
    .optional(),
  displayName: z.string().trim().min(1).max(120).optional(),
  password: z
    .string()
    .min(6, 'Mot de passe trop court (6 car. min)')
    .max(128)
    .optional()
    .or(z.literal('')),
  role: z.enum(['PARENT', 'CHILD']).optional(),
  avatarColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
});

const selfUpdateSchema = z.object({
  displayName: z.string().trim().min(1).max(120).optional(),
  password: z
    .string()
    .min(6, 'Mot de passe trop court (6 car. min)')
    .max(128)
    .optional()
    .or(z.literal('')),
  avatarColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
});

userRoutes.patch('/me', async (c) => {
  const db = getDb();
  if (!db) return c.json({ error: 'Base de données non configurée' }, 503);

  const user = c.get('user');
  const body = await c.req.json().catch(() => null);
  const parsed = selfUpdateSchema.safeParse(body);
  if (!parsed.success) {
    const firstErr = parsed.error.issues[0]?.message ?? 'Données invalides';
    return c.json({ error: firstErr }, 400);
  }

  const updates: Partial<{
    displayName: string;
    passwordHash: string;
    avatarColor: string;
  }> = {};

  if (parsed.data.displayName) updates.displayName = parsed.data.displayName;
  if (parsed.data.avatarColor) updates.avatarColor = parsed.data.avatarColor;
  if (parsed.data.password && parsed.data.password.length >= 6) {
    updates.passwordHash = await hashPassword(parsed.data.password);
  }

  if (Object.keys(updates).length > 0) {
    await db.update(users).set(updates).where(eq(users.id, user.id));
    if (updates.passwordHash) {
      await logAuditEvent(c, {
        userId: user.id,
        username: user.username,
        action: 'PASSWORD_CHANGED',
        success: true,
        detail: 'Modifié depuis Mon profil',
      });
    }
  }

  const [updated] = await db
    .select({
      id: users.id,
      username: users.username,
      displayName: users.displayName,
      role: users.role,
      avatarColor: users.avatarColor,
      totpEnabled: users.totpEnabled,
    })
    .from(users)
    .where(eq(users.id, user.id))
    .limit(1);

  return c.json({ user: updated });
});

userRoutes.patch('/:id', requireParent, async (c) => {
  const db = getDb();
  if (!db) return c.json({ error: 'Base de données non configurée' }, 503);

  const actor = c.get('user');
  const userId = Number(c.req.param('id'));
  if (!Number.isInteger(userId) || userId <= 0) {
    return c.json({ error: 'Identifiant utilisateur invalide' }, 400);
  }

  const existingUser = await db
    .select({ id: users.id, username: users.username })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  if (!existingUser[0]) {
    return c.json({ error: 'Utilisateur introuvable' }, 404);
  }

  const body = await c.req.json().catch(() => null);
  const parsed = updateUserSchema.safeParse(body);
  if (!parsed.success) {
    const firstErr = parsed.error.issues[0]?.message ?? 'Données invalides';
    return c.json({ error: firstErr, details: parsed.error.flatten() }, 400);
  }

  const updates: Partial<{
    username: string;
    displayName: string;
    passwordHash: string;
    role: 'PARENT' | 'CHILD';
    avatarColor: string;
  }> = {};

  if (parsed.data.username) {
    const normalizedUsername = parsed.data.username.toLowerCase();
    const conflict = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.username, normalizedUsername), ne(users.id, userId)))
      .limit(1);

    if (conflict.length > 0) {
      return c.json({ error: 'Cet identifiant est déjà utilisé' }, 409);
    }
    updates.username = normalizedUsername;
  }

  if (parsed.data.displayName) {
    updates.displayName = parsed.data.displayName;
  }
  if (parsed.data.password && parsed.data.password.length >= 6) {
    updates.passwordHash = await hashPassword(parsed.data.password);
  }
  if (parsed.data.role) {
    updates.role = parsed.data.role;
  }
  if (parsed.data.avatarColor) {
    updates.avatarColor = parsed.data.avatarColor;
  }

  if (Object.keys(updates).length > 0) {
    await db.update(users).set(updates).where(eq(users.id, userId));
    if (updates.passwordHash || updates.role) {
      await revokeUserSessions(userId);
    }
    if (updates.passwordHash) {
      await logAuditEvent(c, {
        userId: actor.id,
        username: actor.username,
        action: 'PASSWORD_CHANGED',
        success: true,
        detail: `Mot de passe réinitialisé pour @${existingUser[0].username}`,
      });
    }
  }

  const [updated] = await db
    .select({
      id: users.id,
      username: users.username,
      displayName: users.displayName,
      role: users.role,
      avatarColor: users.avatarColor,
      totpEnabled: users.totpEnabled,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  return c.json({ user: updated });
});

userRoutes.post('/:id/revoke-sessions', requireParent, async (c) => {
  const db = getDb();
  const actor = c.get('user');
  const userId = Number(c.req.param('id'));
  if (!Number.isInteger(userId) || userId <= 0) {
    return c.json({ error: 'Identifiant utilisateur invalide' }, 400);
  }
  await revokeUserSessions(userId);
  const target = db
    ? (await db.select({ username: users.username }).from(users).where(eq(users.id, userId)).limit(1))[0]
    : undefined;
  await logAuditEvent(c, {
    userId: actor.id,
    username: actor.username,
    action: 'SESSIONS_REVOKED',
    success: true,
    detail: target ? `Sessions révoquées pour @${target.username}` : `User #${userId}`,
  });
  return c.json({ ok: true });
});

userRoutes.post('/:id/reset-mfa', requireParent, async (c) => {
  const db = getDb();
  if (!db) return c.json({ error: 'Base de données non configurée' }, 503);

  const actor = c.get('user');
  const userId = Number(c.req.param('id'));
  if (!Number.isInteger(userId) || userId <= 0) {
    return c.json({ error: 'Identifiant utilisateur invalide' }, 400);
  }

  const [target] = await db
    .select({ id: users.id, username: users.username })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  if (!target) {
    return c.json({ error: 'Utilisateur introuvable' }, 404);
  }

  await db
    .update(users)
    .set({ totpEnabled: false, totpSecret: null })
    .where(eq(users.id, userId));

  await logAuditEvent(c, {
    userId: actor.id,
    username: actor.username,
    action: 'MFA_RESET',
    success: true,
    detail: `MFA réinitialisée pour @${target.username}`,
  });

  return c.json({ ok: true });
});

userRoutes.delete('/:id', requireParent, async (c) => {
  const db = getDb();
  if (!db) return c.json({ error: 'Base de données non configurée' }, 503);

  const userId = Number(c.req.param('id'));
  if (!Number.isInteger(userId) || userId <= 0) {
    return c.json({ error: 'Identifiant utilisateur invalide' }, 400);
  }

  const currentUser = c.get('user');
  if (currentUser.id === userId) {
    return c.json({ error: 'Vous ne pouvez pas supprimer votre propre compte' }, 400);
  }

  const target = await db
    .select({ id: users.id, username: users.username, role: users.role })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  if (!target[0]) {
    return c.json({ error: 'Utilisateur introuvable' }, 404);
  }

  if (target[0].role === 'PARENT') {
    const parents = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.role, 'PARENT'));
    if (parents.length <= 1) {
      return c.json({ error: 'Impossible de supprimer le dernier compte Parent' }, 400);
    }
  }

  await db.delete(users).where(eq(users.id, userId));
  await logAuditEvent(c, {
    userId: currentUser.id,
    username: currentUser.username,
    action: 'USER_DELETED',
    success: true,
    detail: `Compte @${target[0].username} supprimé`,
  });
  return c.json({ ok: true });
});




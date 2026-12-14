import { asc, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { hashPassword } from '../auth/password';
import { requireAuth, requireParent, type AuthEnv } from '../auth/session';
import { getDb } from '../db';
import { users } from '../db/schema';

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
    })
    .from(users)
    .orderBy(asc(users.role), asc(users.displayName));

  return c.json({ users: family });
});

userRoutes.post('/', requireParent, async (c) => {
  const db = getDb();
  if (!db) return c.json({ error: 'Base de données non configurée' }, 503);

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

  return c.json(
    {
      user: {
        id: result.insertId,
        username: normalizedUsername,
        displayName: parsed.data.displayName,
        role: parsed.data.role,
        avatarColor,
      },
    },
    201,
  );
});

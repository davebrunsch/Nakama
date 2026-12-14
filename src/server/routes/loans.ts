import { and, asc, eq, or } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { requireAuth, type AuthEnv } from '../auth/session';
import { getDb } from '../db';
import { childSeries, seriesCatalog, users, volumes } from '../db/schema';

export const loanRoutes = new Hono<AuthEnv>();

loanRoutes.use('*', requireAuth);

const loanSchema = z
  .object({
    loanedToUserId: z.number().int().positive().nullable().optional(),
    loanedToName: z.string().trim().min(1).max(120).nullable().optional(),
  })
  .refine((d) => Boolean(d.loanedToUserId) || Boolean(d.loanedToName), {
    message: 'Indiquez à qui le tome est prêté',
  });

loanRoutes.get('/', async (c) => {
  const db = getDb();
  if (!db) return c.json({ error: 'Base de données non configurée' }, 503);

  const user = c.get('user');

  const baseQuery = db
    .select({
      volumeId: volumes.id,
      childSeriesId: volumes.childSeriesId,
      volumeNumber: volumes.volumeNumber,
      volumeNumberEnd: volumes.volumeNumberEnd,
      loanedToUserId: volumes.loanedToUserId,
      loanedToName: volumes.loanedToName,
      loanedAt: volumes.loanedAt,
      ownerId: childSeries.childId,
      ownerName: users.displayName,
      ownerColor: users.avatarColor,
      seriesTitle: seriesCatalog.titleFr,
      coverUrl: seriesCatalog.coverUrl,
    })
    .from(volumes)
    .innerJoin(childSeries, eq(volumes.childSeriesId, childSeries.id))
    .innerJoin(users, eq(childSeries.childId, users.id))
    .innerJoin(seriesCatalog, eq(childSeries.seriesCatalogId, seriesCatalog.id));

  const rows =
    user.role === 'PARENT'
      ? await baseQuery.where(eq(volumes.status, 'LOANED')).orderBy(asc(volumes.loanedAt))
      : await baseQuery
          .where(
            and(
              eq(volumes.status, 'LOANED'),
              or(eq(childSeries.childId, user.id), eq(volumes.loanedToUserId, user.id)),
            ),
          )
          .orderBy(asc(volumes.loanedAt));

  const allUsers = await db
    .select({ id: users.id, displayName: users.displayName })
    .from(users);
  const userMap = new Map(allUsers.map((u) => [u.id, u.displayName]));

  const now = Date.now();
  const items = rows.map((r) => {
    const loanedAtMs = r.loanedAt ? new Date(r.loanedAt).getTime() : now;
    const daysLoaned = Math.max(0, Math.floor((now - loanedAtMs) / (1000 * 60 * 60 * 24)));
    const borrowerName = r.loanedToUserId
      ? (userMap.get(r.loanedToUserId) ?? r.loanedToName ?? 'Fratrie')
      : (r.loanedToName ?? 'Copain');

    return {
      ...r,
      borrowerName,
      daysLoaned,
      isOverdue: daysLoaned >= 30,
      canReturn: user.role === 'PARENT' || r.ownerId === user.id,
    };
  });

  const overdueCount = items.filter((i) => i.isOverdue).length;
  return c.json({ loans: items, overdueCount });
});

loanRoutes.post('/volumes/:volumeId/loan', async (c) => {
  const db = getDb();
  if (!db) return c.json({ error: 'Base de données non configurée' }, 503);

  const volumeId = Number(c.req.param('volumeId'));
  if (!Number.isInteger(volumeId) || volumeId <= 0) {
    return c.json({ error: 'Identifiant invalide' }, 400);
  }

  const user = c.get('user');
  const rows = await db
    .select({ id: volumes.id, childId: childSeries.childId })
    .from(volumes)
    .innerJoin(childSeries, eq(volumes.childSeriesId, childSeries.id))
    .where(eq(volumes.id, volumeId))
    .limit(1);

  if (!rows[0]) return c.json({ error: 'Tome introuvable' }, 404);
  if (user.role === 'CHILD' && rows[0].childId !== user.id) {
    return c.json({ error: 'Modification non autorisée' }, 403);
  }

  const body = await c.req.json().catch(() => null);
  const parsed = loanSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? 'Données invalides' }, 400);
  }

  if (parsed.data.loanedToUserId && parsed.data.loanedToUserId === rows[0].childId) {
    return c.json({ error: 'Impossible de prêter un tome à son propre propriétaire' }, 400);
  }

  await db
    .update(volumes)
    .set({
      status: 'LOANED',
      loanedToUserId: parsed.data.loanedToUserId ?? null,
      loanedToName: parsed.data.loanedToUserId ? null : (parsed.data.loanedToName ?? null),
      loanedAt: new Date(),
    })
    .where(eq(volumes.id, volumeId));

  return c.json({ ok: true });
});

loanRoutes.post('/volumes/:volumeId/return', async (c) => {
  const db = getDb();
  if (!db) return c.json({ error: 'Base de données non configurée' }, 503);

  const volumeId = Number(c.req.param('volumeId'));
  if (!Number.isInteger(volumeId) || volumeId <= 0) {
    return c.json({ error: 'Identifiant invalide' }, 400);
  }

  const user = c.get('user');
  const rows = await db
    .select({ id: volumes.id, childId: childSeries.childId })
    .from(volumes)
    .innerJoin(childSeries, eq(volumes.childSeriesId, childSeries.id))
    .where(eq(volumes.id, volumeId))
    .limit(1);

  if (!rows[0]) return c.json({ error: 'Tome introuvable' }, 404);
  if (user.role === 'CHILD' && rows[0].childId !== user.id) {
    return c.json({ error: 'Modification non autorisée' }, 403);
  }

  await db
    .update(volumes)
    .set({
      status: 'OWNED',
      loanedToUserId: null,
      loanedToName: null,
      loanedAt: null,
    })
    .where(eq(volumes.id, volumeId));

  return c.json({ ok: true });
});

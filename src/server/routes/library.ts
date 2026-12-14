import { and, asc, eq, inArray } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { requireAuth, requireParent, type AuthEnv } from '../auth/session';
import { getDb } from '../db';
import {
  charactersCatalog,
  childSeries,
  seriesCatalog,
  users,
  volumes,
} from '../db/schema';
import { getAniListMangaById } from '../services/anilist';
import {
  computeCollectionStats,
  findCoveringVolume,
  safeHttpUrlSchema,
} from '../utils/validation';

export const libraryRoutes = new Hono<AuthEnv>();

libraryRoutes.use('*', requireAuth);

const addSeriesSchema = z.object({
  childId: z.number().int().positive(),
  anilistId: z.number().int().positive().nullable().optional(),
  titleFr: z.string().trim().min(1).max(255).optional(),
  titleOriginal: z.string().trim().max(255).nullable().optional(),
  synopsis: z.string().nullable().optional(),
  coverUrl: safeHttpUrlSchema,
  statusFr: z.enum(['ONGOING', 'FINISHED']).optional(),
  publisherFr: z.string().trim().max(120).nullable().optional(),
  trackedEdition: z.enum(['CLASSIC', 'PERFECT', 'DOUBLE', 'COLOSSAL']).default('CLASSIC'),
  totalVolumesEditionFr: z.number().int().min(0).max(500).default(0),
  ownedUpTo: z.number().int().min(0).max(500).default(0),
  location: z.enum(['PAPA', 'MAMAN', 'SHARED']).default('PAPA'),
});

const updateSeriesSchema = z.object({
  customTitleFr: z.string().trim().max(255).nullable().optional(),
  trackedEdition: z.enum(['CLASSIC', 'PERFECT', 'DOUBLE', 'COLOSSAL']).optional(),
  totalVolumesEditionFr: z.number().int().min(0).max(500).optional(),
  lastReadVolume: z.number().int().min(0).max(500).optional(),
  trackingStatus: z.enum(['ACTIVE', 'PAUSED', 'COMPLETED']).optional(),
  location: z.enum(['PAPA', 'MAMAN', 'SHARED']).optional(),
  rating: z.number().int().min(1).max(5).nullable().optional(),
  review: z.string().trim().max(2000).nullable().optional(),
});

const batchLocationSchema = z.object({
  childSeriesIds: z.array(z.number().int().positive()).min(1).max(200),
  location: z.enum(['PAPA', 'MAMAN', 'SHARED']),
});

const batchOwnedSchema = z.object({
  upTo: z.number().int().min(1).max(500),
});

const toggleVolumeSchema = z.object({
  volumeNumber: z.number().int().min(0).max(500),
});

const createVolumeSchema = z.object({
  category: z.enum(['MAIN', 'SPINOFF', 'GUIDEBOOK', 'NOVEL', 'BOXSET']).default('MAIN'),
  volumeNumber: z.number().int().min(0).max(500),
  volumeNumberEnd: z.number().int().min(0).max(500).nullable().optional(),
  editionVariant: z.enum(['CLASSIC', 'COLLECTOR', 'PERFECT', 'DOUBLE']).default('CLASSIC'),
  wantedAsCollector: z.boolean().default(false),
  customTitle: z.string().trim().max(255).nullable().optional(),
  notes: z.string().max(1000).nullable().optional(),
  status: z.enum(['OWNED', 'MISSING', 'LOANED']).default('OWNED'),
});

const updateVolumeSchema = z.object({
  status: z.enum(['OWNED', 'MISSING', 'LOANED']).optional(),
  isRead: z.boolean().optional(),
  editionVariant: z.enum(['CLASSIC', 'COLLECTOR', 'PERFECT', 'DOUBLE']).optional(),
  wantedAsCollector: z.boolean().optional(),
  volumeNumberEnd: z.number().int().min(0).max(500).nullable().optional(),
  customTitle: z.string().trim().max(255).nullable().optional(),
  notes: z.string().max(1000).nullable().optional(),
});

function sanitizeVolume(v: typeof volumes.$inferSelect, isParent: boolean) {
  if (isParent) return v;
  const { secretGiftStatus: _s1, secretBoughtByUserId: _s2, ...safe } = v;
  return safe;
}

libraryRoutes.get('/children', async (c) => {
  const db = getDb();
  if (!db) return c.json({ error: 'Base de données non configurée' }, 503);

  const user = c.get('user');
  const rows = await db
    .select({
      id: users.id,
      username: users.username,
      displayName: users.displayName,
      role: users.role,
      avatarColor: users.avatarColor,
    })
    .from(users)
    .where(eq(users.role, 'CHILD'))
    .orderBy(asc(users.displayName));

  return c.json({
    children: rows.map((r) => ({
      ...r,
      isOwn: r.id === user.id,
      canEdit: user.role === 'PARENT' || r.id === user.id,
    })),
  });
});

libraryRoutes.get('/all', requireParent, async (c) => {
  const db = getDb();
  if (!db) return c.json({ error: 'Base de données non configurée' }, 503);

  const seriesRows = await db
    .select({
      id: childSeries.id,
      childId: childSeries.childId,
      childDisplayName: users.displayName,
      childAvatarColor: users.avatarColor,
      seriesCatalogId: childSeries.seriesCatalogId,
      trackedEdition: childSeries.trackedEdition,
      totalVolumesEditionFr: childSeries.totalVolumesEditionFr,
      lastReadVolume: childSeries.lastReadVolume,
      trackingStatus: childSeries.trackingStatus,
      location: childSeries.location,
      rating: childSeries.rating,
      review: childSeries.review,
      customTitleFr: childSeries.customTitleFr,
      catalogTitleFr: seriesCatalog.titleFr,
      titleOriginal: seriesCatalog.titleOriginal,
      coverUrl: seriesCatalog.coverUrl,
      statusFr: seriesCatalog.statusFr,
      publisherFr: seriesCatalog.publisherFr,
    })
    .from(childSeries)
    .innerJoin(seriesCatalog, eq(childSeries.seriesCatalogId, seriesCatalog.id))
    .innerJoin(users, eq(childSeries.childId, users.id))
    .orderBy(asc(seriesCatalog.titleFr), asc(users.displayName));

  const seriesIds = seriesRows.map((s) => s.id);
  const allVolumes =
    seriesIds.length > 0
      ? await db.select().from(volumes).where(inArray(volumes.childSeriesId, seriesIds))
      : [];

  const volumesBySeries = new Map<number, Array<typeof volumes.$inferSelect>>();
  for (const v of allVolumes) {
    const list = volumesBySeries.get(v.childSeriesId) ?? [];
    list.push(v);
    volumesBySeries.set(v.childSeriesId, list);
  }

  const items = seriesRows.map((s) => {
    const sVols = volumesBySeries.get(s.id) ?? [];
    const stats = computeCollectionStats(sVols, s.totalVolumesEditionFr);
    return {
      ...s,
      titleFr: s.customTitleFr || s.catalogTitleFr,
      ...stats,
      spinoffCount: sVols.filter((v) => v.category !== 'MAIN' && v.status !== 'MISSING').length,
    };
  });

  return c.json({ canEdit: true, series: items });
});

libraryRoutes.get('/:childId', async (c) => {
  const db = getDb();
  if (!db) return c.json({ error: 'Base de données non configurée' }, 503);

  const childId = Number(c.req.param('childId'));
  if (!Number.isInteger(childId) || childId <= 0) {
    return c.json({ error: 'Identifiant enfant invalide' }, 400);
  }

  const user = c.get('user');
  const canEdit = user.role === 'PARENT' || user.id === childId;

  const seriesRows = await db
    .select({
      id: childSeries.id,
      childId: childSeries.childId,
      seriesCatalogId: childSeries.seriesCatalogId,
      trackedEdition: childSeries.trackedEdition,
      totalVolumesEditionFr: childSeries.totalVolumesEditionFr,
      lastReadVolume: childSeries.lastReadVolume,
      trackingStatus: childSeries.trackingStatus,
      location: childSeries.location,
      rating: childSeries.rating,
      review: childSeries.review,
      customTitleFr: childSeries.customTitleFr,
      catalogTitleFr: seriesCatalog.titleFr,
      titleOriginal: seriesCatalog.titleOriginal,
      coverUrl: seriesCatalog.coverUrl,
      statusFr: seriesCatalog.statusFr,
      publisherFr: seriesCatalog.publisherFr,
    })
    .from(childSeries)
    .innerJoin(seriesCatalog, eq(childSeries.seriesCatalogId, seriesCatalog.id))
    .where(eq(childSeries.childId, childId))
    .orderBy(asc(seriesCatalog.titleFr));

  const seriesIds = seriesRows.map((s) => s.id);
  const allVolumes =
    seriesIds.length > 0
      ? await db.select().from(volumes).where(inArray(volumes.childSeriesId, seriesIds))
      : [];

  const volumesBySeries = new Map<number, Array<typeof volumes.$inferSelect>>();
  for (const v of allVolumes) {
    const list = volumesBySeries.get(v.childSeriesId) ?? [];
    list.push(v);
    volumesBySeries.set(v.childSeriesId, list);
  }

  const items = seriesRows.map((s) => {
    const sVols = volumesBySeries.get(s.id) ?? [];
    const stats = computeCollectionStats(sVols, s.totalVolumesEditionFr);
    return {
      ...s,
      titleFr: s.customTitleFr || s.catalogTitleFr,
      ...stats,
      spinoffCount: sVols.filter((v) => v.category !== 'MAIN' && v.status !== 'MISSING').length,
    };
  });

  return c.json({ canEdit, series: items });
});

libraryRoutes.post('/series', async (c) => {
  const db = getDb();
  if (!db) return c.json({ error: 'Base de données non configurée' }, 503);

  const user = c.get('user');
  const body = await c.req.json().catch(() => null);
  const parsed = addSeriesSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Données invalides', details: parsed.error.flatten() }, 400);
  }

  const data = parsed.data;
  if (user.role === 'CHILD' && data.childId !== user.id) {
    return c.json({ error: 'Vous ne pouvez ajouter des séries que dans votre bibliothèque' }, 403);
  }

  let catalogId: number | null = null;

  if (data.anilistId) {
    const existing = await db
      .select({ id: seriesCatalog.id })
      .from(seriesCatalog)
      .where(eq(seriesCatalog.anilistId, data.anilistId))
      .limit(1);

    if (existing[0]) {
      catalogId = existing[0].id;
    } else {
      const media = await getAniListMangaById(data.anilistId).catch(() => null);
      const titleFr = data.titleFr || media?.titleFr;
      if (!titleFr) {
        return c.json({ error: 'Titre de la série requis' }, 400);
      }

      const [inserted] = await db.insert(seriesCatalog).values({
        anilistId: data.anilistId,
        titleFr,
        titleOriginal: data.titleOriginal ?? media?.titleOriginal ?? null,
        synopsis: data.synopsis ?? media?.synopsis ?? null,
        coverUrl: data.coverUrl ?? media?.coverUrl ?? null,
        statusFr: data.statusFr ?? media?.statusFr ?? 'ONGOING',
        publisherFr: data.publisherFr ?? null,
      });
      catalogId = inserted.insertId;

      if (media?.characters.length) {
        await db.insert(charactersCatalog).values(
          media.characters.map((ch) => ({
            seriesCatalogId: catalogId!,
            anilistCharId: ch.anilistCharId,
            name: ch.name,
            imageUrl: ch.imageUrl,
          })),
        );
      }
    }
  } else {
    if (!data.titleFr) {
      return c.json({ error: 'Le titre français est requis' }, 400);
    }
    const [inserted] = await db.insert(seriesCatalog).values({
      anilistId: null,
      titleFr: data.titleFr,
      titleOriginal: data.titleOriginal ?? null,
      synopsis: data.synopsis ?? null,
      coverUrl: data.coverUrl ?? null,
      statusFr: data.statusFr ?? 'ONGOING',
      publisherFr: data.publisherFr ?? null,
    });
    catalogId = inserted.insertId;
  }

  const alreadyTracked = await db
    .select({ id: childSeries.id })
    .from(childSeries)
    .where(and(eq(childSeries.childId, data.childId), eq(childSeries.seriesCatalogId, catalogId)))
    .limit(1);

  if (alreadyTracked[0]) {
    return c.json({ error: 'Cette série est déjà dans cette bibliothèque' }, 409);
  }

  const [csResult] = await db.insert(childSeries).values({
    childId: data.childId,
    seriesCatalogId: catalogId,
    trackedEdition: data.trackedEdition,
    totalVolumesEditionFr: data.totalVolumesEditionFr,
    lastReadVolume: 0,
    trackingStatus: 'ACTIVE',
    location: data.location,
  });

  const childSeriesId = csResult.insertId;

  if (data.ownedUpTo > 0) {
    const editionVariant =
      data.trackedEdition === 'PERFECT'
        ? 'PERFECT'
        : data.trackedEdition === 'DOUBLE'
          ? 'DOUBLE'
          : 'CLASSIC';
    const batch = Array.from({ length: data.ownedUpTo }, (_, i) => ({
      childSeriesId,
      category: 'MAIN' as const,
      volumeNumber: i + 1,
      editionVariant: editionVariant as 'CLASSIC' | 'PERFECT' | 'DOUBLE',
      status: 'OWNED' as const,
    }));
    await db.insert(volumes).values(batch);
  }

  return c.json({ id: childSeriesId }, 201);
});

libraryRoutes.get('/series/:childSeriesId', async (c) => {
  const db = getDb();
  if (!db) return c.json({ error: 'Base de données non configurée' }, 503);

  const childSeriesId = Number(c.req.param('childSeriesId'));
  if (!Number.isInteger(childSeriesId) || childSeriesId <= 0) {
    return c.json({ error: 'Identifiant invalide' }, 400);
  }

  const user = c.get('user');
  const rows = await db
    .select({
      id: childSeries.id,
      childId: childSeries.childId,
      seriesCatalogId: childSeries.seriesCatalogId,
      trackedEdition: childSeries.trackedEdition,
      totalVolumesEditionFr: childSeries.totalVolumesEditionFr,
      lastReadVolume: childSeries.lastReadVolume,
      trackingStatus: childSeries.trackingStatus,
      location: childSeries.location,
      rating: childSeries.rating,
      review: childSeries.review,
      customTitleFr: childSeries.customTitleFr,
      catalogTitleFr: seriesCatalog.titleFr,
      titleOriginal: seriesCatalog.titleOriginal,
      synopsis: seriesCatalog.synopsis,
      coverUrl: seriesCatalog.coverUrl,
      statusFr: seriesCatalog.statusFr,
      publisherFr: seriesCatalog.publisherFr,
    })
    .from(childSeries)
    .innerJoin(seriesCatalog, eq(childSeries.seriesCatalogId, seriesCatalog.id))
    .where(eq(childSeries.id, childSeriesId))
    .limit(1);

  const series = rows[0];
  if (!series) {
    return c.json({ error: 'Série introuvable' }, 404);
  }

  const canEdit = user.role === 'PARENT' || user.id === series.childId;
  const seriesVolumes = await db
    .select()
    .from(volumes)
    .where(eq(volumes.childSeriesId, childSeriesId))
    .orderBy(asc(volumes.category), asc(volumes.volumeNumber));

  const stats = computeCollectionStats(seriesVolumes, series.totalVolumesEditionFr);
  const safeVolumes = seriesVolumes.map((v) => sanitizeVolume(v, user.role === 'PARENT'));

  return c.json({
    canEdit,
    series: { ...series, titleFr: series.customTitleFr || series.catalogTitleFr, ...stats },
    volumes: safeVolumes,
  });
});

libraryRoutes.post('/series/batch-location', async (c) => {
  const db = getDb();
  if (!db) return c.json({ error: 'Base de données non configurée' }, 503);

  const user = c.get('user');
  const body = await c.req.json().catch(() => null);
  const parsed = batchLocationSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Données invalides' }, 400);
  }

  const targetSeries = await db
    .select({ id: childSeries.id, childId: childSeries.childId })
    .from(childSeries)
    .where(inArray(childSeries.id, parsed.data.childSeriesIds));

  const allowedIds = targetSeries
    .filter((s) => user.role === 'PARENT' || s.childId === user.id)
    .map((s) => s.id);

  if (allowedIds.length === 0) {
    return c.json({ error: 'Aucune série autorisée' }, 403);
  }

  await db
    .update(childSeries)
    .set({ location: parsed.data.location })
    .where(inArray(childSeries.id, allowedIds));

  return c.json({ ok: true, updated: allowedIds.length });
});

libraryRoutes.patch('/series/:childSeriesId', async (c) => {
  const db = getDb();
  if (!db) return c.json({ error: 'Base de données non configurée' }, 503);

  const childSeriesId = Number(c.req.param('childSeriesId'));
  if (!Number.isInteger(childSeriesId) || childSeriesId <= 0) {
    return c.json({ error: 'Identifiant invalide' }, 400);
  }

  const user = c.get('user');
  const existing = await db
    .select()
    .from(childSeries)
    .where(eq(childSeries.id, childSeriesId))
    .limit(1);

  if (!existing[0]) return c.json({ error: 'Série introuvable' }, 404);
  if (user.role === 'CHILD' && existing[0].childId !== user.id) {
    return c.json({ error: 'Modification non autorisée' }, 403);
  }

  const body = await c.req.json().catch(() => null);
  const parsed = updateSeriesSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Données invalides' }, 400);
  }

  await db.update(childSeries).set(parsed.data).where(eq(childSeries.id, childSeriesId));

  if (parsed.data.lastReadVolume !== undefined) {
    const mainVols = await db
      .select({ id: volumes.id, volumeNumber: volumes.volumeNumber })
      .from(volumes)
      .where(and(eq(volumes.childSeriesId, childSeriesId), eq(volumes.category, 'MAIN')));

    const toMarkRead = mainVols
      .filter((v) => v.volumeNumber <= parsed.data.lastReadVolume!)
      .map((v) => v.id);
    const toMarkUnread = mainVols
      .filter((v) => v.volumeNumber > parsed.data.lastReadVolume!)
      .map((v) => v.id);

    if (toMarkRead.length > 0) {
      await db.update(volumes).set({ isRead: true }).where(inArray(volumes.id, toMarkRead));
    }
    if (toMarkUnread.length > 0) {
      await db.update(volumes).set({ isRead: false }).where(inArray(volumes.id, toMarkUnread));
    }
  }

  return c.json({ ok: true });
});

libraryRoutes.delete('/series/:childSeriesId', async (c) => {
  const db = getDb();
  if (!db) return c.json({ error: 'Base de données non configurée' }, 503);

  const childSeriesId = Number(c.req.param('childSeriesId'));
  if (!Number.isInteger(childSeriesId) || childSeriesId <= 0) {
    return c.json({ error: 'Identifiant invalide' }, 400);
  }

  const user = c.get('user');
  const existing = await db
    .select({ childId: childSeries.childId })
    .from(childSeries)
    .where(eq(childSeries.id, childSeriesId))
    .limit(1);

  if (!existing[0]) return c.json({ error: 'Série introuvable' }, 404);
  if (user.role === 'CHILD' && existing[0].childId !== user.id) {
    return c.json({ error: 'Suppression non autorisée' }, 403);
  }

  await db.delete(childSeries).where(eq(childSeries.id, childSeriesId));
  return c.json({ ok: true });
});

libraryRoutes.post('/series/:childSeriesId/batch-owned', async (c) => {
  const db = getDb();
  if (!db) return c.json({ error: 'Base de données non configurée' }, 503);

  const childSeriesId = Number(c.req.param('childSeriesId'));
  const user = c.get('user');

  const cs = await db
    .select()
    .from(childSeries)
    .where(eq(childSeries.id, childSeriesId))
    .limit(1);

  if (!cs[0]) return c.json({ error: 'Série introuvable' }, 404);
  if (user.role === 'CHILD' && cs[0].childId !== user.id) {
    return c.json({ error: 'Modification non autorisée' }, 403);
  }

  const body = await c.req.json().catch(() => null);
  const parsed = batchOwnedSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: 'Nombre de tomes invalide' }, 400);

  const existingVols = await db
    .select()
    .from(volumes)
    .where(and(eq(volumes.childSeriesId, childSeriesId), eq(volumes.category, 'MAIN')));

  const covered = new Set<number>();
  const missingIdsToOwn: number[] = [];

  for (const v of existingVols) {
    const end = v.volumeNumberEnd && v.volumeNumberEnd >= v.volumeNumber ? v.volumeNumberEnd : v.volumeNumber;
    if (v.status === 'MISSING' && v.volumeNumber <= parsed.data.upTo) {
      missingIdsToOwn.push(v.id);
    }
    for (let n = v.volumeNumber; n <= end; n++) {
      covered.add(n);
    }
  }

  if (missingIdsToOwn.length > 0) {
    await db
      .update(volumes)
      .set({ status: 'OWNED' })
      .where(inArray(volumes.id, missingIdsToOwn));
  }

  const editionVariant =
    cs[0].trackedEdition === 'PERFECT'
      ? 'PERFECT'
      : cs[0].trackedEdition === 'DOUBLE'
        ? 'DOUBLE'
        : 'CLASSIC';

  const toInsert: Array<{
    childSeriesId: number;
    category: 'MAIN';
    volumeNumber: number;
    editionVariant: 'CLASSIC' | 'PERFECT' | 'DOUBLE';
    status: 'OWNED';
  }> = [];

  for (let n = 1; n <= parsed.data.upTo; n++) {
    if (!covered.has(n)) {
      toInsert.push({
        childSeriesId,
        category: 'MAIN',
        volumeNumber: n,
        editionVariant,
        status: 'OWNED',
      });
    }
  }

  if (toInsert.length > 0) {
    await db.insert(volumes).values(toInsert);
  }

  if (parsed.data.upTo > cs[0].totalVolumesEditionFr) {
    await db
      .update(childSeries)
      .set({ totalVolumesEditionFr: parsed.data.upTo })
      .where(eq(childSeries.id, childSeriesId));
  }

  return c.json({ ok: true, added: toInsert.length, updated: missingIdsToOwn.length });
});

libraryRoutes.post('/series/:childSeriesId/toggle-volume', async (c) => {
  const db = getDb();
  if (!db) return c.json({ error: 'Base de données non configurée' }, 503);

  const childSeriesId = Number(c.req.param('childSeriesId'));
  const user = c.get('user');

  const cs = await db
    .select()
    .from(childSeries)
    .where(eq(childSeries.id, childSeriesId))
    .limit(1);

  if (!cs[0]) return c.json({ error: 'Série introuvable' }, 404);
  if (user.role === 'CHILD' && cs[0].childId !== user.id) {
    return c.json({ error: 'Modification non autorisée' }, 403);
  }

  const body = await c.req.json().catch(() => null);
  const parsed = toggleVolumeSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: 'Numéro de tome invalide' }, 400);

  const mainVols = await db
    .select()
    .from(volumes)
    .where(and(eq(volumes.childSeriesId, childSeriesId), eq(volumes.category, 'MAIN')));

  const covering = findCoveringVolume(mainVols, parsed.data.volumeNumber);

  if (covering) {
    if (covering.status === 'LOANED') {
      return c.json({ error: 'Ce tome est actuellement prêté' }, 409);
    }

    let nextStatus: 'OWNED' | 'MISSING';
    let nextIsRead: boolean;

    if (covering.status === 'MISSING') {
      nextStatus = 'OWNED';
      nextIsRead = false;
    } else if (!covering.isRead) {
      nextStatus = 'OWNED';
      nextIsRead = true;
    } else {
      nextStatus = 'MISSING';
      nextIsRead = false;
    }

    await db
      .update(volumes)
      .set({ status: nextStatus, isRead: nextIsRead })
      .where(eq(volumes.id, covering.id));
    return c.json({ status: nextStatus, isRead: nextIsRead, volumeId: covering.id });
  }

  const editionVariant =
    cs[0].trackedEdition === 'PERFECT'
      ? 'PERFECT'
      : cs[0].trackedEdition === 'DOUBLE'
        ? 'DOUBLE'
        : 'CLASSIC';

  const [inserted] = await db.insert(volumes).values({
    childSeriesId,
    category: 'MAIN',
    volumeNumber: parsed.data.volumeNumber,
    editionVariant,
    status: 'OWNED',
    isRead: false,
  });

  return c.json({ status: 'OWNED', isRead: false, volumeId: inserted.insertId });
});

libraryRoutes.post('/series/:childSeriesId/volumes', async (c) => {
  const db = getDb();
  if (!db) return c.json({ error: 'Base de données non configurée' }, 503);

  const childSeriesId = Number(c.req.param('childSeriesId'));
  const user = c.get('user');

  const cs = await db
    .select()
    .from(childSeries)
    .where(eq(childSeries.id, childSeriesId))
    .limit(1);

  if (!cs[0]) return c.json({ error: 'Série introuvable' }, 404);
  if (user.role === 'CHILD' && cs[0].childId !== user.id) {
    return c.json({ error: 'Modification non autorisée' }, 403);
  }

  const body = await c.req.json().catch(() => null);
  const parsed = createVolumeSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Données invalides', details: parsed.error.flatten() }, 400);
  }

  const [inserted] = await db.insert(volumes).values({
    childSeriesId,
    category: parsed.data.category,
    volumeNumber: parsed.data.volumeNumber,
    volumeNumberEnd: parsed.data.volumeNumberEnd ?? null,
    editionVariant: parsed.data.editionVariant,
    wantedAsCollector: parsed.data.wantedAsCollector,
    customTitle: parsed.data.customTitle ?? null,
    notes: parsed.data.notes ?? null,
    status: parsed.data.status,
  });

  return c.json({ id: inserted.insertId }, 201);
});

libraryRoutes.patch('/volumes/:volumeId', async (c) => {
  const db = getDb();
  if (!db) return c.json({ error: 'Base de données non configurée' }, 503);

  const volumeId = Number(c.req.param('volumeId'));
  if (!Number.isInteger(volumeId) || volumeId <= 0) {
    return c.json({ error: 'Identifiant invalide' }, 400);
  }

  const user = c.get('user');
  const rows = await db
    .select({
      volumeId: volumes.id,
      childId: childSeries.childId,
    })
    .from(volumes)
    .innerJoin(childSeries, eq(volumes.childSeriesId, childSeries.id))
    .where(eq(volumes.id, volumeId))
    .limit(1);

  if (!rows[0]) return c.json({ error: 'Tome introuvable' }, 404);
  if (user.role === 'CHILD' && rows[0].childId !== user.id) {
    return c.json({ error: 'Modification non autorisée' }, 403);
  }

  const body = await c.req.json().catch(() => null);
  const parsed = updateVolumeSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: 'Données invalides' }, 400);

  await db.update(volumes).set(parsed.data).where(eq(volumes.id, volumeId));
  return c.json({ ok: true });
});

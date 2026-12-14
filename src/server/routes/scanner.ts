import { and, asc, eq, inArray } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { requireAuth, type AuthEnv } from '../auth/session';
import { getDb } from '../db';
import { childSeries, seriesCatalog, users, volumes } from '../db/schema';
import { normalizeIsbn13, resolveIsbn13 } from '../services/isbn';
import { findCoveringVolume } from '../utils/validation';

export const scannerRoutes = new Hono<AuthEnv>();

scannerRoutes.use('*', requireAuth);

const burstAddSchema = z.object({
  childSeriesId: z.number().int().positive(),
  volumeNumber: z.number().int().min(0).max(500),
  isbn13: z.string().max(20).nullable().optional(),
  editionVariant: z.enum(['CLASSIC', 'COLLECTOR', 'PERFECT', 'DOUBLE']).optional(),
});

function normalizeTitleForMatch(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

scannerRoutes.get('/lookup', async (c) => {
  const db = getDb();
  if (!db) return c.json({ error: 'Base de données non configurée' }, 503);

  const rawIsbn = c.req.query('isbn') ?? '';
  const isbn13 = normalizeIsbn13(rawIsbn);
  if (!isbn13) {
    return c.json({ error: 'Code ISBN-13 invalide (13 chiffres commençant par 978 ou 979)' }, 400);
  }

  const user = c.get('user');
  const metadata = await resolveIsbn13(isbn13);
  if (!metadata) {
    return c.json({ error: 'ISBN invalide' }, 400);
  }

  const allSeries = await db
    .select({
      childSeriesId: childSeries.id,
      childId: childSeries.childId,
      seriesCatalogId: childSeries.seriesCatalogId,
      childDisplayName: users.displayName,
      childAvatarColor: users.avatarColor,
      trackedEdition: childSeries.trackedEdition,
      totalVolumesEditionFr: childSeries.totalVolumesEditionFr,
      lastReadVolume: childSeries.lastReadVolume,
      location: childSeries.location,
      customTitleFr: childSeries.customTitleFr,
      titleFr: seriesCatalog.titleFr,
      titleOriginal: seriesCatalog.titleOriginal,
    })
    .from(childSeries)
    .innerJoin(seriesCatalog, eq(childSeries.seriesCatalogId, seriesCatalog.id))
    .innerJoin(users, eq(childSeries.childId, users.id))
    .orderBy(asc(users.displayName), asc(seriesCatalog.titleFr));

  const isbnMatches = await db
    .select({
      childSeriesId: volumes.childSeriesId,
      volumeNumber: volumes.volumeNumber,
      status: volumes.status,
      secretGiftStatus: volumes.secretGiftStatus,
    })
    .from(volumes)
    .where(eq(volumes.isbn13, isbn13));

  const isbnMatchedSeriesIds = new Set(isbnMatches.map((m) => m.childSeriesId));
  const detectedNorm = metadata.detectedSeriesTitle
    ? normalizeTitleForMatch(metadata.detectedSeriesTitle)
    : '';

  const matchedSeries = allSeries.filter((s) => {
    if (isbnMatchedSeriesIds.has(s.childSeriesId)) return true;
    if (!detectedNorm) return false;
    const effectiveTitle = s.customTitleFr || s.titleFr;
    const frNorm = normalizeTitleForMatch(effectiveTitle);
    const origNorm = s.titleOriginal ? normalizeTitleForMatch(s.titleOriginal) : '';
    return (
      (frNorm && (detectedNorm.includes(frNorm) || frNorm.includes(detectedNorm))) ||
      (origNorm && (detectedNorm.includes(origNorm) || origNorm.includes(detectedNorm)))
    );
  });

  const matchedIds = matchedSeries.map((m) => m.childSeriesId);
  const seriesVolumes =
    matchedIds.length > 0
      ? await db.select().from(volumes).where(inArray(volumes.childSeriesId, matchedIds))
      : [];

  const targetVol = metadata.detectedVolumeNumber ?? isbnMatches[0]?.volumeNumber ?? null;

  // Build sibling ownership map by seriesCatalogId for duplicate detection
  const ownedByCatalog = new Map<
    number,
    Array<{ childId: number; childDisplayName: string; location: string }>
  >();
  if (targetVol !== null) {
    for (const s of matchedSeries) {
      const sVols = seriesVolumes.filter((v) => v.childSeriesId === s.childSeriesId && v.category === 'MAIN');
      const found = findCoveringVolume(sVols, targetVol);
      if (found && (found.status === 'OWNED' || found.status === 'LOANED')) {
        const list = ownedByCatalog.get(s.seriesCatalogId) ?? [];
        list.push({
          childId: s.childId,
          childDisplayName: s.childDisplayName,
          location: s.location,
        });
        ownedByCatalog.set(s.seriesCatalogId, list);
      }
    }
  }

  const matches = matchedSeries.map((s) => {
    const sVols = seriesVolumes.filter((v) => v.childSeriesId === s.childSeriesId && v.category === 'MAIN');
    let volStatus: 'OWNED' | 'MISSING' | 'LOANED' = 'MISSING';
    let secretBoughtWarning = false;

    if (targetVol !== null) {
      const found = findCoveringVolume(sVols, targetVol);
      if (found) {
        volStatus = found.status;
        if (user.role === 'PARENT' && found.secretGiftStatus === 'BOUGHT_SECRET') {
          secretBoughtWarning = true;
        }
      }
    }

    const siblingOwnedBy = (ownedByCatalog.get(s.seriesCatalogId) ?? [])
      .filter((o) => o.childId !== s.childId)
      .map(({ childDisplayName, location }) => ({ childDisplayName, location }));

    return {
      childSeriesId: s.childSeriesId,
      childId: s.childId,
      childDisplayName: s.childDisplayName,
      childAvatarColor: s.childAvatarColor,
      seriesTitle: s.customTitleFr || s.titleFr,
      trackedEdition: s.trackedEdition,
      lastReadVolume: s.lastReadVolume,
      targetVolume: targetVol,
      volumeStatus: volStatus,
      siblingOwnedBy,
      ...(user.role === 'PARENT' ? { secretBoughtWarning } : {}),
    };
  });

  return c.json({ metadata, matches });
});

scannerRoutes.post('/burst-add', async (c) => {
  const db = getDb();
  if (!db) return c.json({ error: 'Base de données non configurée' }, 503);

  const user = c.get('user');
  const body = await c.req.json().catch(() => null);
  const parsed = burstAddSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Données invalides' }, 400);
  }

  const cs = await db
    .select()
    .from(childSeries)
    .where(eq(childSeries.id, parsed.data.childSeriesId))
    .limit(1);

  if (!cs[0]) return c.json({ error: 'Série introuvable' }, 404);
  if (user.role === 'CHILD' && cs[0].childId !== user.id) {
    return c.json({ error: 'Modification non autorisée' }, 403);
  }

  const cleanIsbn = parsed.data.isbn13 ? normalizeIsbn13(parsed.data.isbn13) : null;
  const mainVols = await db
    .select()
    .from(volumes)
    .where(and(eq(volumes.childSeriesId, parsed.data.childSeriesId), eq(volumes.category, 'MAIN')));

  const covering = findCoveringVolume(mainVols, parsed.data.volumeNumber);

  if (covering) {
    await db
      .update(volumes)
      .set({
        status: covering.status === 'LOANED' ? 'LOANED' : 'OWNED',
        ...(cleanIsbn ? { isbn13: cleanIsbn } : {}),
        ...(parsed.data.editionVariant ? { editionVariant: parsed.data.editionVariant } : {}),
      })
      .where(eq(volumes.id, covering.id));
    return c.json({ ok: true, alreadyExisted: covering.status === 'OWNED' });
  }

  const defaultVariant =
    parsed.data.editionVariant ??
    (cs[0].trackedEdition === 'PERFECT'
      ? 'PERFECT'
      : cs[0].trackedEdition === 'DOUBLE'
        ? 'DOUBLE'
        : 'CLASSIC');

  await db.insert(volumes).values({
    childSeriesId: parsed.data.childSeriesId,
    category: 'MAIN',
    volumeNumber: parsed.data.volumeNumber,
    editionVariant: defaultVariant,
    isbn13: cleanIsbn,
    status: 'OWNED',
  });

  if (parsed.data.volumeNumber > cs[0].totalVolumesEditionFr) {
    await db
      .update(childSeries)
      .set({ totalVolumesEditionFr: parsed.data.volumeNumber })
      .where(eq(childSeries.id, parsed.data.childSeriesId));
  }

  return c.json({ ok: true, alreadyExisted: false }, 201);
});

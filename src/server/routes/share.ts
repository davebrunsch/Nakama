import crypto from 'node:crypto';
import { and, asc, desc, eq, gt, inArray } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { requireAuth, requireParent, type AuthEnv } from '../auth/session';
import { getDb } from '../db';
import {
  charactersCatalog,
  childSeries,
  favoriteCharacters,
  giftReservations,
  seriesCatalog,
  shareLinks,
  users,
  volumes,
  wishlistItems,
} from '../db/schema';

export const shareRoutes = new Hono<AuthEnv>();

const createLinkSchema = z.object({
  childId: z.number().int().positive(),
  label: z.string().trim().min(1).max(120),
  expiresInDays: z.number().int().min(1).max(365).default(30),
});

const reserveSchema = z.object({
  itemType: z.enum(['VOLUME', 'WISHLIST']),
  childSeriesId: z.number().int().positive().optional(),
  volumeNumber: z.number().int().min(0).max(500).optional(),
  wishlistItemId: z.number().int().positive().optional(),
  reservedByName: z.string().trim().min(1, 'Indiquez votre prénom').max(120),
});

// ─── Parent Share Link Management ────────────────────────────────────────────

shareRoutes.get('/links', requireAuth, requireParent, async (c) => {
  const db = getDb();
  if (!db) return c.json({ error: 'Base de données non configurée' }, 503);

  const links = await db
    .select({
      id: shareLinks.id,
      token: shareLinks.token,
      childId: shareLinks.childId,
      childDisplayName: users.displayName,
      label: shareLinks.label,
      expiresAt: shareLinks.expiresAt,
      createdAt: shareLinks.createdAt,
    })
    .from(shareLinks)
    .innerJoin(users, eq(shareLinks.childId, users.id))
    .orderBy(desc(shareLinks.createdAt));

  const reservations = await db.select().from(giftReservations);
  const resCountByLink = new Map<number, number>();
  for (const r of reservations) {
    resCountByLink.set(r.shareLinkId, (resCountByLink.get(r.shareLinkId) ?? 0) + 1);
  }

  return c.json({
    links: links.map((l) => ({
      ...l,
      reservationCount: resCountByLink.get(l.id) ?? 0,
      isExpired: new Date(l.expiresAt).getTime() < Date.now(),
    })),
  });
});

shareRoutes.post('/links', requireAuth, requireParent, async (c) => {
  const db = getDb();
  if (!db) return c.json({ error: 'Base de données non configurée' }, 503);

  const user = c.get('user');
  const body = await c.req.json().catch(() => null);
  const parsed = createLinkSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? 'Données invalides' }, 400);
  }

  const token = crypto.randomBytes(24).toString('hex');
  const expiresAt = new Date(Date.now() + parsed.data.expiresInDays * 24 * 60 * 60 * 1000);

  const [inserted] = await db.insert(shareLinks).values({
    token,
    childId: parsed.data.childId,
    createdByParentId: user.id,
    label: parsed.data.label,
    expiresAt,
  });

  return c.json(
    {
      id: inserted.insertId,
      token,
      urlPath: `/share/${token}`,
      expiresAt,
    },
    201,
  );
});

shareRoutes.delete('/links/:id', requireAuth, requireParent, async (c) => {
  const db = getDb();
  if (!db) return c.json({ error: 'Base de données non configurée' }, 503);

  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) return c.json({ error: 'Identifiant invalide' }, 400);

  await db.delete(shareLinks).where(eq(shareLinks.id, id));
  return c.json({ ok: true });
});

shareRoutes.get('/reservations', requireAuth, requireParent, async (c) => {
  const db = getDb();
  if (!db) return c.json({ error: 'Base de données non configurée' }, 503);

  const rows = await db.select().from(giftReservations);
  return c.json({ reservations: rows });
});

// ─── Public Family Share Endpoints (Token-Gated) ─────────────────────────────

shareRoutes.get('/public/:token', async (c) => {
  const db = getDb();
  if (!db) return c.json({ error: 'Base de données non configurée' }, 503);

  const token = c.req.param('token');
  const linkRows = await db
    .select({
      id: shareLinks.id,
      childId: shareLinks.childId,
      childDisplayName: users.displayName,
      label: shareLinks.label,
      expiresAt: shareLinks.expiresAt,
    })
    .from(shareLinks)
    .innerJoin(users, eq(shareLinks.childId, users.id))
    .where(and(eq(shareLinks.token, token), gt(shareLinks.expiresAt, new Date())))
    .limit(1);

  const link = linkRows[0];
  if (!link) {
    return c.json({ error: 'Ce lien de partage est invalide ou a expiré.' }, 404);
  }

  const existingReservations = await db
    .select()
    .from(giftReservations)
    .where(eq(giftReservations.childId, link.childId));

  const reservedVolumeKeys = new Set(
    existingReservations
      .filter((r) => r.itemType === 'VOLUME' && r.childSeriesId && r.volumeNumber !== null)
      .map((r) => `${r.childSeriesId}:${r.volumeNumber}`),
  );
  const reservedWishlistIds = new Set(
    existingReservations
      .filter((r) => r.itemType === 'WISHLIST' && r.wishlistItemId)
      .map((r) => r.wishlistItemId!),
  );

  // Next logical volume per series (excluding secret-bought and reserved)
  const seriesRows = await db
    .select({
      childSeriesId: childSeries.id,
      trackedEdition: childSeries.trackedEdition,
      totalVolumesEditionFr: childSeries.totalVolumesEditionFr,
      titleFr: seriesCatalog.titleFr,
      coverUrl: seriesCatalog.coverUrl,
    })
    .from(childSeries)
    .innerJoin(seriesCatalog, eq(childSeries.seriesCatalogId, seriesCatalog.id))
    .where(eq(childSeries.childId, link.childId))
    .orderBy(asc(seriesCatalog.titleFr));

  const seriesIds = seriesRows.map((s) => s.childSeriesId);
  const allVols =
    seriesIds.length > 0
      ? await db.select().from(volumes).where(inArray(volumes.childSeriesId, seriesIds))
      : [];

  const nextVolumes: Array<{
    childSeriesId: number;
    seriesTitle: string;
    coverUrl: string | null;
    trackedEdition: string;
    volumeNumber: number;
  }> = [];

  for (const s of seriesRows) {
    const sVols = allVols.filter((v) => v.childSeriesId === s.childSeriesId && v.category === 'MAIN');
    const covered = new Set<number>();
    const volByNum = new Map<number, typeof volumes.$inferSelect>();
    let maxOwned = 0;

    for (const v of sVols) {
      volByNum.set(v.volumeNumber, v);
      if (v.status === 'OWNED' || v.status === 'LOANED') {
        const end = v.volumeNumberEnd && v.volumeNumberEnd >= v.volumeNumber ? v.volumeNumberEnd : v.volumeNumber;
        for (let n = v.volumeNumber; n <= end; n++) {
          covered.add(n);
          if (n > maxOwned) maxOwned = n;
        }
      }
    }

    const upper = s.totalVolumesEditionFr > 0 ? s.totalVolumesEditionFr : maxOwned + 1;
    for (let n = 1; n <= upper; n++) {
      if (!covered.has(n)) {
        const existing = volByNum.get(n);
        if (
          existing?.secretGiftStatus === 'BOUGHT_SECRET' ||
          reservedVolumeKeys.has(`${s.childSeriesId}:${n}`)
        ) {
          continue;
        }
        nextVolumes.push({
          childSeriesId: s.childSeriesId,
          seriesTitle: s.titleFr,
          coverUrl: s.coverUrl,
          trackedEdition: s.trackedEdition,
          volumeNumber: n,
        });
        break;
      }
    }
  }

  // Non-secret, unbought, unreserved wishlist items
  const wishRows = await db
    .select({
      id: wishlistItems.id,
      title: wishlistItems.title,
      imageUrl: wishlistItems.imageUrl,
      childNotes: wishlistItems.childNotes,
      giftStatus: wishlistItems.giftStatus,
    })
    .from(wishlistItems)
    .where(and(eq(wishlistItems.childId, link.childId), eq(wishlistItems.isParentSecret, false)))
    .orderBy(asc(wishlistItems.id));

  const availableWishlist = wishRows
    .filter(
      (w) =>
        w.giftStatus !== 'BOUGHT' &&
        w.giftStatus !== 'GIFTED' &&
        !reservedWishlistIds.has(w.id),
    )
    .map(({ id, title, imageUrl, childNotes }) => ({ id, title, imageUrl, childNotes }));

  // Favorite characters
  const favChars = await db
    .select({
      rank: favoriteCharacters.rank,
      name: charactersCatalog.name,
      imageUrl: charactersCatalog.imageUrl,
      seriesTitle: seriesCatalog.titleFr,
    })
    .from(favoriteCharacters)
    .innerJoin(childSeries, eq(favoriteCharacters.childSeriesId, childSeries.id))
    .innerJoin(seriesCatalog, eq(childSeries.seriesCatalogId, seriesCatalog.id))
    .innerJoin(charactersCatalog, eq(favoriteCharacters.characterCatalogId, charactersCatalog.id))
    .where(eq(childSeries.childId, link.childId))
    .orderBy(asc(favoriteCharacters.rank));

  return c.json({
    childName: link.childDisplayName,
    label: link.label,
    expiresAt: link.expiresAt,
    nextVolumes,
    wishlist: availableWishlist,
    favoriteCharacters: favChars,
  });
});

shareRoutes.post('/public/:token/reserve', async (c) => {
  const db = getDb();
  if (!db) return c.json({ error: 'Base de données non configurée' }, 503);

  const token = c.req.param('token');
  const linkRows = await db
    .select()
    .from(shareLinks)
    .where(and(eq(shareLinks.token, token), gt(shareLinks.expiresAt, new Date())))
    .limit(1);

  const link = linkRows[0];
  if (!link) {
    return c.json({ error: 'Lien invalide ou expiré' }, 404);
  }

  const body = await c.req.json().catch(() => null);
  const parsed = reserveSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? 'Données invalides' }, 400);
  }

  if (parsed.data.itemType === 'VOLUME') {
    if (!parsed.data.childSeriesId || parsed.data.volumeNumber === undefined) {
      return c.json({ error: 'Série et tome requis' }, 400);
    }
    const existing = await db
      .select({ id: giftReservations.id })
      .from(giftReservations)
      .where(
        and(
          eq(giftReservations.childId, link.childId),
          eq(giftReservations.itemType, 'VOLUME'),
          eq(giftReservations.childSeriesId, parsed.data.childSeriesId),
          eq(giftReservations.volumeNumber, parsed.data.volumeNumber),
        ),
      )
      .limit(1);

    if (existing[0]) {
      return c.json({ error: 'Déjà réservé par un proche !' }, 409);
    }

    await db.insert(giftReservations).values({
      shareLinkId: link.id,
      childId: link.childId,
      itemType: 'VOLUME',
      childSeriesId: parsed.data.childSeriesId,
      volumeNumber: parsed.data.volumeNumber,
      reservedByName: parsed.data.reservedByName,
    });
  } else {
    if (!parsed.data.wishlistItemId) {
      return c.json({ error: 'Article requis' }, 400);
    }
    const existing = await db
      .select({ id: giftReservations.id })
      .from(giftReservations)
      .where(
        and(
          eq(giftReservations.childId, link.childId),
          eq(giftReservations.itemType, 'WISHLIST'),
          eq(giftReservations.wishlistItemId, parsed.data.wishlistItemId),
        ),
      )
      .limit(1);

    if (existing[0]) {
      return c.json({ error: 'Déjà réservé par un proche !' }, 409);
    }

    await db.insert(giftReservations).values({
      shareLinkId: link.id,
      childId: link.childId,
      itemType: 'WISHLIST',
      wishlistItemId: parsed.data.wishlistItemId,
      reservedByName: parsed.data.reservedByName,
    });
  }

  return c.json({ ok: true }, 201);
});

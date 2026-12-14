import { and, asc, eq, inArray } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { requireAuth, requireParent, type AuthEnv } from '../auth/session';
import { getDb } from '../db';
import {
  charactersCatalog,
  childSeries,
  favoriteCharacters,
  seriesCatalog,
  users,
  volumes,
  wishlistItems,
} from '../db/schema';
import { getAniListMangaById } from '../services/anilist';
import { findCoveringVolume, safeHttpUrlSchema } from '../utils/validation';

export const giftRoutes = new Hono<AuthEnv>();

giftRoutes.use('*', requireAuth);

const setTopCharacterSchema = z.object({
  characterCatalogId: z.number().int().positive(),
  rank: z.number().int().min(1).max(3).nullable(),
});

const secretVolumeSchema = z.object({
  childSeriesId: z.number().int().positive(),
  volumeNumber: z.number().int().min(0).max(500),
  action: z.enum(['BUY_SECRET', 'GIFT_NOW', 'CANCEL_SECRET', 'BUY_DIRECT']),
});

const createWishlistSchema = z.object({
  childId: z.number().int().positive().optional(),
  seriesCatalogId: z.number().int().positive().nullable().optional(),
  characterCatalogId: z.number().int().positive().nullable().optional(),
  title: z.string().trim().min(1).max(255),
  imageUrl: safeHttpUrlSchema,
  childNotes: z.string().max(1000).nullable().optional(),
  isParentSecret: z.boolean().optional(),
  estimatedPrice: z.number().min(0).max(100000).nullable().optional(),
  merchantUrl: safeHttpUrlSchema,
  parentNotes: z.string().max(1000).nullable().optional(),
});

const updateWishlistSchema = z.object({
  title: z.string().trim().min(1).max(255).optional(),
  childNotes: z.string().max(1000).nullable().optional(),
  giftStatus: z.enum(['IDEA', 'SPOTTED', 'BOUGHT', 'GIFTED']).optional(),
  handledByParentId: z.number().int().positive().nullable().optional(),
  estimatedPrice: z.number().min(0).max(100000).nullable().optional(),
  merchantUrl: safeHttpUrlSchema,
  parentNotes: z.string().max(1000).nullable().optional(),
});

// ─── Characters & Top 3 ──────────────────────────────────────────────────────

giftRoutes.get('/series/:childSeriesId/characters', async (c) => {
  const db = getDb();
  if (!db) return c.json({ error: 'Base de données non configurée' }, 503);

  const childSeriesId = Number(c.req.param('childSeriesId'));
  if (!Number.isInteger(childSeriesId) || childSeriesId <= 0) {
    return c.json({ error: 'Identifiant invalide' }, 400);
  }

  const csRows = await db
    .select({
      id: childSeries.id,
      seriesCatalogId: childSeries.seriesCatalogId,
      anilistId: seriesCatalog.anilistId,
    })
    .from(childSeries)
    .innerJoin(seriesCatalog, eq(childSeries.seriesCatalogId, seriesCatalog.id))
    .where(eq(childSeries.id, childSeriesId))
    .limit(1);

  const cs = csRows[0];
  if (!cs) return c.json({ error: 'Série introuvable' }, 404);

  let chars = await db
    .select()
    .from(charactersCatalog)
    .where(eq(charactersCatalog.seriesCatalogId, cs.seriesCatalogId))
    .orderBy(asc(charactersCatalog.id));

  // Lazy-load from AniList if catalog had no characters yet
  if (chars.length === 0 && cs.anilistId) {
    const media = await getAniListMangaById(cs.anilistId).catch(() => null);
    if (media?.characters.length) {
      await db.insert(charactersCatalog).values(
        media.characters.map((ch) => ({
          seriesCatalogId: cs.seriesCatalogId,
          anilistCharId: ch.anilistCharId,
          name: ch.name,
          imageUrl: ch.imageUrl,
        })),
      );
      chars = await db
        .select()
        .from(charactersCatalog)
        .where(eq(charactersCatalog.seriesCatalogId, cs.seriesCatalogId))
        .orderBy(asc(charactersCatalog.id));
    }
  }

  const favs = await db
    .select()
    .from(favoriteCharacters)
    .where(eq(favoriteCharacters.childSeriesId, childSeriesId))
    .orderBy(asc(favoriteCharacters.rank));

  const rankByCharId = new Map(favs.map((f) => [f.characterCatalogId, f.rank]));

  return c.json({
    characters: chars.map((ch) => ({
      ...ch,
      rank: rankByCharId.get(ch.id) ?? null,
    })),
  });
});

giftRoutes.post('/series/:childSeriesId/characters', async (c) => {
  const db = getDb();
  if (!db) return c.json({ error: 'Base de données non configurée' }, 503);

  const childSeriesId = Number(c.req.param('childSeriesId'));
  const user = c.get('user');

  const cs = await db
    .select({ childId: childSeries.childId })
    .from(childSeries)
    .where(eq(childSeries.id, childSeriesId))
    .limit(1);

  if (!cs[0]) return c.json({ error: 'Série introuvable' }, 404);
  if (user.role === 'CHILD' && cs[0].childId !== user.id) {
    return c.json({ error: 'Modification non autorisée' }, 403);
  }

  const body = await c.req.json().catch(() => null);
  const parsed = setTopCharacterSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: 'Données invalides' }, 400);

  // Remove any existing entry for this character in this series
  await db
    .delete(favoriteCharacters)
    .where(
      and(
        eq(favoriteCharacters.childSeriesId, childSeriesId),
        eq(favoriteCharacters.characterCatalogId, parsed.data.characterCatalogId),
      ),
    );

  if (parsed.data.rank !== null) {
    // Also remove whoever held this rank previously
    await db
      .delete(favoriteCharacters)
      .where(
        and(
          eq(favoriteCharacters.childSeriesId, childSeriesId),
          eq(favoriteCharacters.rank, parsed.data.rank),
        ),
      );

    await db.insert(favoriteCharacters).values({
      childSeriesId,
      characterCatalogId: parsed.data.characterCatalogId,
      rank: parsed.data.rank,
    });
  }

  return c.json({ ok: true });
});

// ─── Parent Visual Memo (Top Characters Face Board) ──────────────────────────

giftRoutes.get('/memo', requireParent, async (c) => {
  const db = getDb();
  if (!db) return c.json({ error: 'Base de données non configurée' }, 503);

  const rows = await db
    .select({
      favId: favoriteCharacters.id,
      rank: favoriteCharacters.rank,
      childId: childSeries.childId,
      childDisplayName: users.displayName,
      childAvatarColor: users.avatarColor,
      seriesCatalogId: seriesCatalog.id,
      seriesTitle: seriesCatalog.titleFr,
      characterCatalogId: charactersCatalog.id,
      characterName: charactersCatalog.name,
      characterImageUrl: charactersCatalog.imageUrl,
    })
    .from(favoriteCharacters)
    .innerJoin(childSeries, eq(favoriteCharacters.childSeriesId, childSeries.id))
    .innerJoin(users, eq(childSeries.childId, users.id))
    .innerJoin(seriesCatalog, eq(childSeries.seriesCatalogId, seriesCatalog.id))
    .innerJoin(charactersCatalog, eq(favoriteCharacters.characterCatalogId, charactersCatalog.id))
    .orderBy(asc(users.displayName), asc(seriesCatalog.titleFr), asc(favoriteCharacters.rank));

  return c.json({ memo: rows });
});

// ─── Parent Shopping List (Volumes to Buy + Secret Gifts) ─────────────────────

giftRoutes.get('/to-buy', requireParent, async (c) => {
  const db = getDb();
  if (!db) return c.json({ error: 'Base de données non configurée' }, 503);

  const allSeries = await db
    .select({
      childSeriesId: childSeries.id,
      childId: childSeries.childId,
      seriesCatalogId: childSeries.seriesCatalogId,
      childDisplayName: users.displayName,
      childAvatarColor: users.avatarColor,
      trackedEdition: childSeries.trackedEdition,
      totalVolumesEditionFr: childSeries.totalVolumesEditionFr,
      trackingStatus: childSeries.trackingStatus,
      location: childSeries.location,
      customTitleFr: childSeries.customTitleFr,
      titleFr: seriesCatalog.titleFr,
      coverUrl: seriesCatalog.coverUrl,
    })
    .from(childSeries)
    .innerJoin(users, eq(childSeries.childId, users.id))
    .innerJoin(seriesCatalog, eq(childSeries.seriesCatalogId, seriesCatalog.id))
    .orderBy(asc(users.displayName), asc(seriesCatalog.titleFr));

  const seriesIds = allSeries.map((s) => s.childSeriesId);
  const allVols =
    seriesIds.length > 0
      ? await db.select().from(volumes).where(inArray(volumes.childSeriesId, seriesIds))
      : [];

  const allUsers = await db.select({ id: users.id, displayName: users.displayName }).from(users);
  const userMap = new Map(allUsers.map((u) => [u.id, u.displayName]));

  // Precompute covered volumes per series & per catalogId for sibling duplicate detection
  const coveredBySeries = new Map<number, Set<number>>();
  const volsBySeries = new Map<number, Array<typeof volumes.$inferSelect>>();
  for (const s of allSeries) {
    const sVols = allVols.filter((v) => v.childSeriesId === s.childSeriesId && v.category === 'MAIN');
    volsBySeries.set(s.childSeriesId, sVols);
    const covered = new Set<number>();
    for (const v of sVols) {
      if (v.status === 'OWNED' || v.status === 'LOANED') {
        const end = v.volumeNumberEnd && v.volumeNumberEnd >= v.volumeNumber ? v.volumeNumberEnd : v.volumeNumber;
        for (let n = v.volumeNumber; n <= end; n++) {
          covered.add(n);
        }
      }
    }
    coveredBySeries.set(s.childSeriesId, covered);
  }

  const items: Array<{
    childSeriesId: number;
    childId: number;
    childDisplayName: string;
    childAvatarColor: string;
    seriesTitle: string;
    coverUrl: string | null;
    trackedEdition: string;
    location: string;
    volumeNumber: number;
    isNextLogical: boolean;
    wantedAsCollector: boolean;
    secretGiftStatus: 'NONE' | 'SPOTTED' | 'BOUGHT_SECRET';
    secretBoughtByName: string | null;
    siblingOwnedBy: Array<{ childDisplayName: string; location: string }>;
  }> = [];

  for (const s of allSeries) {
    if (s.trackingStatus === 'PAUSED' || s.trackingStatus === 'COMPLETED') {
      continue;
    }

    const sVols = volsBySeries.get(s.childSeriesId) ?? [];
    const covered = coveredBySeries.get(s.childSeriesId) ?? new Set<number>();
    let maxOwned = 0;
    for (const n of covered) {
      if (n > maxOwned) maxOwned = n;
    }

    const upper = s.totalVolumesEditionFr > 0 ? s.totalVolumesEditionFr : maxOwned + 1;
    let firstMissingAssigned = false;

    const siblingSeries = allSeries.filter(
      (other) => other.seriesCatalogId === s.seriesCatalogId && other.childId !== s.childId,
    );

    for (let n = 1; n <= upper; n++) {
      if (!covered.has(n)) {
        const existing = findCoveringVolume(sVols, n);
        const isNext = !firstMissingAssigned;
        firstMissingAssigned = true;

        const siblingOwnedBy = siblingSeries
          .filter((other) => coveredBySeries.get(other.childSeriesId)?.has(n))
          .map((other) => ({
            childDisplayName: other.childDisplayName,
            location: other.location,
          }));

        items.push({
          childSeriesId: s.childSeriesId,
          childId: s.childId,
          childDisplayName: s.childDisplayName,
          childAvatarColor: s.childAvatarColor,
          seriesTitle: s.customTitleFr || s.titleFr,
          coverUrl: s.coverUrl,
          trackedEdition: s.trackedEdition,
          location: s.location,
          volumeNumber: n,
          isNextLogical: isNext,
          wantedAsCollector: existing?.wantedAsCollector ?? false,
          secretGiftStatus: existing?.secretGiftStatus ?? 'NONE',
          secretBoughtByName: existing?.secretBoughtByUserId
            ? (userMap.get(existing.secretBoughtByUserId) ?? null)
            : null,
          siblingOwnedBy,
        });
      }
    }
  }

  return c.json({ items });
});

giftRoutes.post('/volumes/secret', requireParent, async (c) => {
  const db = getDb();
  if (!db) return c.json({ error: 'Base de données non configurée' }, 503);

  const user = c.get('user');
  const body = await c.req.json().catch(() => null);
  const parsed = secretVolumeSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: 'Données invalides' }, 400);

  const { childSeriesId, volumeNumber, action } = parsed.data;
  const cs = await db
    .select()
    .from(childSeries)
    .where(eq(childSeries.id, childSeriesId))
    .limit(1);

  if (!cs[0]) return c.json({ error: 'Série introuvable' }, 404);

  const mainVols = await db
    .select()
    .from(volumes)
    .where(and(eq(volumes.childSeriesId, childSeriesId), eq(volumes.category, 'MAIN')));

  const existing = findCoveringVolume(mainVols, volumeNumber);

  const editionVariant =
    cs[0].trackedEdition === 'PERFECT'
      ? 'PERFECT'
      : cs[0].trackedEdition === 'DOUBLE'
        ? 'DOUBLE'
        : 'CLASSIC';

  if (existing) {
    if (action === 'BUY_SECRET') {
      await db
        .update(volumes)
        .set({ secretGiftStatus: 'BOUGHT_SECRET', secretBoughtByUserId: user.id })
        .where(eq(volumes.id, existing.id));
    } else if (action === 'GIFT_NOW' || action === 'BUY_DIRECT') {
      await db
        .update(volumes)
        .set({ status: 'OWNED', secretGiftStatus: 'NONE', secretBoughtByUserId: null })
        .where(eq(volumes.id, existing.id));
    } else if (action === 'CANCEL_SECRET') {
      await db
        .update(volumes)
        .set({ secretGiftStatus: 'NONE', secretBoughtByUserId: null })
        .where(eq(volumes.id, existing.id));
    }
    return c.json({ ok: true });
  }

  await db.insert(volumes).values({
    childSeriesId,
    category: 'MAIN',
    volumeNumber,
    editionVariant,
    status: action === 'GIFT_NOW' || action === 'BUY_DIRECT' ? 'OWNED' : 'MISSING',
    secretGiftStatus: action === 'BUY_SECRET' ? 'BOUGHT_SECRET' : 'NONE',
    secretBoughtByUserId: action === 'BUY_SECRET' ? user.id : null,
  });

  return c.json({ ok: true }, 201);
});

// ─── Wishlist (Child-safe filtering) ─────────────────────────────────────────

giftRoutes.get('/wishlist', async (c) => {
  const db = getDb();
  if (!db) return c.json({ error: 'Base de données non configurée' }, 503);

  const user = c.get('user');
  const isParent = user.role === 'PARENT';

  const baseQuery = db
    .select({
      id: wishlistItems.id,
      childId: wishlistItems.childId,
      childDisplayName: users.displayName,
      childAvatarColor: users.avatarColor,
      seriesCatalogId: wishlistItems.seriesCatalogId,
      characterCatalogId: wishlistItems.characterCatalogId,
      title: wishlistItems.title,
      imageUrl: wishlistItems.imageUrl,
      childNotes: wishlistItems.childNotes,
      isParentSecret: wishlistItems.isParentSecret,
      giftStatus: wishlistItems.giftStatus,
      handledByParentId: wishlistItems.handledByParentId,
      estimatedPrice: wishlistItems.estimatedPrice,
      merchantUrl: wishlistItems.merchantUrl,
      parentNotes: wishlistItems.parentNotes,
    })
    .from(wishlistItems)
    .innerJoin(users, eq(wishlistItems.childId, users.id));

  const rows = isParent
    ? await baseQuery.orderBy(asc(users.displayName), asc(wishlistItems.id))
    : await baseQuery
        .where(and(eq(wishlistItems.childId, user.id), eq(wishlistItems.isParentSecret, false)))
        .orderBy(asc(wishlistItems.id));

  if (!isParent) {
    return c.json({
      items: rows.map((r) => ({
        id: r.id,
        childId: r.childId,
        seriesCatalogId: r.seriesCatalogId,
        characterCatalogId: r.characterCatalogId,
        title: r.title,
        imageUrl: r.imageUrl,
        childNotes: r.childNotes,
      })),
    });
  }

  return c.json({ items: rows });
});

giftRoutes.post('/wishlist', async (c) => {
  const db = getDb();
  if (!db) return c.json({ error: 'Base de données non configurée' }, 503);

  const user = c.get('user');
  const isParent = user.role === 'PARENT';

  const body = await c.req.json().catch(() => null);
  const parsed = createWishlistSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? 'Données invalides' }, 400);
  }

  const targetChildId = isParent ? (parsed.data.childId ?? user.id) : user.id;

  const [inserted] = await db.insert(wishlistItems).values({
    childId: targetChildId,
    seriesCatalogId: parsed.data.seriesCatalogId ?? null,
    characterCatalogId: parsed.data.characterCatalogId ?? null,
    title: parsed.data.title,
    imageUrl: parsed.data.imageUrl ?? null,
    childNotes: parsed.data.childNotes ?? null,
    isParentSecret: isParent ? (parsed.data.isParentSecret ?? false) : false,
    giftStatus: 'IDEA',
    handledByParentId: isParent ? user.id : null,
    estimatedPrice: isParent ? (parsed.data.estimatedPrice ?? null) : null,
    merchantUrl: isParent ? (parsed.data.merchantUrl ?? null) : null,
    parentNotes: isParent ? (parsed.data.parentNotes ?? null) : null,
  });

  return c.json({ id: inserted.insertId }, 201);
});

giftRoutes.patch('/wishlist/:id', async (c) => {
  const db = getDb();
  if (!db) return c.json({ error: 'Base de données non configurée' }, 503);

  const id = Number(c.req.param('id'));
  const user = c.get('user');
  const isParent = user.role === 'PARENT';

  const existing = await db
    .select()
    .from(wishlistItems)
    .where(eq(wishlistItems.id, id))
    .limit(1);

  if (!existing[0]) return c.json({ error: 'Article introuvable' }, 404);
  if (!isParent && (existing[0].childId !== user.id || existing[0].isParentSecret)) {
    return c.json({ error: 'Modification non autorisée' }, 403);
  }

  const body = await c.req.json().catch(() => null);
  const parsed = updateWishlistSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: 'Données invalides' }, 400);

  const updates = isParent
    ? parsed.data
    : {
        ...(parsed.data.title !== undefined ? { title: parsed.data.title } : {}),
        ...(parsed.data.childNotes !== undefined ? { childNotes: parsed.data.childNotes } : {}),
      };

  if (Object.keys(updates).length > 0) {
    await db.update(wishlistItems).set(updates).where(eq(wishlistItems.id, id));
  }

  return c.json({ ok: true });
});

giftRoutes.delete('/wishlist/:id', async (c) => {
  const db = getDb();
  if (!db) return c.json({ error: 'Base de données non configurée' }, 503);

  const id = Number(c.req.param('id'));
  const user = c.get('user');
  const isParent = user.role === 'PARENT';

  const existing = await db
    .select()
    .from(wishlistItems)
    .where(eq(wishlistItems.id, id))
    .limit(1);

  if (!existing[0]) return c.json({ error: 'Article introuvable' }, 404);
  if (!isParent && (existing[0].childId !== user.id || existing[0].isParentSecret)) {
    return c.json({ error: 'Suppression non autorisée' }, 403);
  }

  await db.delete(wishlistItems).where(eq(wishlistItems.id, id));
  return c.json({ ok: true });
});

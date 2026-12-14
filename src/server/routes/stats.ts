import { asc, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { requireAuth, requireParent, type AuthEnv } from '../auth/session';
import { getDb } from '../db';
import {
  childSeries,
  seriesCatalog,
  users,
  volumes,
  wishlistItems,
} from '../db/schema';
import { computeCollectionStats } from '../utils/validation';

export const statsRoutes = new Hono<AuthEnv>();

statsRoutes.use('*', requireAuth);

statsRoutes.get('/', async (c) => {
  const db = getDb();
  if (!db) return c.json({ error: 'Base de données non configurée' }, 503);

  const user = c.get('user');
  const isParent = user.role === 'PARENT';

  const allChildren = await db
    .select({
      id: users.id,
      displayName: users.displayName,
      avatarColor: users.avatarColor,
    })
    .from(users)
    .where(eq(users.role, 'CHILD'))
    .orderBy(asc(users.displayName));

  const seriesRows = await db
    .select({
      id: childSeries.id,
      childId: childSeries.childId,
      totalVolumesEditionFr: childSeries.totalVolumesEditionFr,
      lastReadVolume: childSeries.lastReadVolume,
      trackingStatus: childSeries.trackingStatus,
      location: childSeries.location,
      publisherFr: seriesCatalog.publisherFr,
    })
    .from(childSeries)
    .innerJoin(seriesCatalog, eq(childSeries.seriesCatalogId, seriesCatalog.id));

  const visibleSeries = isParent
    ? seriesRows
    : seriesRows.filter((s) => s.childId === user.id);

  const allVols = await db.select().from(volumes);
  const volsBySeries = new Map<number, Array<typeof volumes.$inferSelect>>();
  for (const v of allVols) {
    const list = volsBySeries.get(v.childSeriesId) ?? [];
    list.push(v);
    volsBySeries.set(v.childSeriesId, list);
  }

  let totalVolumesOwned = 0;
  let totalVolumesRead = 0;
  let totalLoans = 0;
  let overdueLoans = 0;
  let completedSeries = 0;

  const byLocation = { PAPA: 0, MAMAN: 0, SHARED: 0 };
  const publisherCounts = new Map<string, number>();
  const childStatsMap = new Map<
    number,
    { seriesCount: number; volumesOwned: number; volumesRead: number }
  >();

  const now = Date.now();
  for (const s of visibleSeries) {
    const sVols = volsBySeries.get(s.id) ?? [];
    const stats = computeCollectionStats(sVols, s.totalVolumesEditionFr);
    const readCount = Math.min(s.lastReadVolume, stats.ownedCount);

    totalVolumesOwned += stats.ownedCount;
    totalVolumesRead += readCount;
    if (
      s.trackingStatus === 'COMPLETED' ||
      (s.totalVolumesEditionFr > 0 && stats.ownedCount >= s.totalVolumesEditionFr)
    ) {
      completedSeries += 1;
    }

    byLocation[s.location] = (byLocation[s.location] ?? 0) + stats.ownedCount;

    if (s.publisherFr) {
      publisherCounts.set(s.publisherFr, (publisherCounts.get(s.publisherFr) ?? 0) + 1);
    }

    const cs = childStatsMap.get(s.childId) ?? {
      seriesCount: 0,
      volumesOwned: 0,
      volumesRead: 0,
    };
    cs.seriesCount += 1;
    cs.volumesOwned += stats.ownedCount;
    cs.volumesRead += readCount;
    childStatsMap.set(s.childId, cs);

    for (const v of sVols) {
      if (v.status === 'LOANED') {
        totalLoans += 1;
        if (v.loanedAt) {
          const days = Math.floor((now - new Date(v.loanedAt).getTime()) / (1000 * 60 * 60 * 24));
          if (days >= 30) overdueLoans += 1;
        }
      }
    }
  }

  const byChild = (isParent ? allChildren : allChildren.filter((ch) => ch.id === user.id)).map(
    (ch) => {
      const st = childStatsMap.get(ch.id) ?? {
        seriesCount: 0,
        volumesOwned: 0,
        volumesRead: 0,
      };
      return {
        childId: ch.id,
        displayName: ch.displayName,
        avatarColor: ch.avatarColor,
        ...st,
      };
    },
  );

  const topPublishers = Array.from(publisherCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([name, count]) => ({ name, count }));

  let giftBudget: { totalEstimated: number; itemCount: number } | null = null;
  if (isParent) {
    const wishes = await db.select().from(wishlistItems);
    const activeWishes = wishes.filter((w) => w.giftStatus !== 'GIFTED');
    const totalEstimated = activeWishes.reduce((sum, w) => sum + (w.estimatedPrice ?? 0), 0);
    giftBudget = {
      totalEstimated: Math.round(totalEstimated * 100) / 100,
      itemCount: activeWishes.length,
    };
  }

  return c.json({
    totalSeries: visibleSeries.length,
    totalVolumesOwned,
    totalVolumesRead,
    totalLoans,
    overdueLoans,
    completedSeries,
    byLocation,
    byChild,
    topPublishers,
    giftBudget,
  });
});

statsRoutes.get('/export', requireParent, async (c) => {
  const db = getDb();
  if (!db) return c.json({ error: 'Base de données non configurée' }, 503);

  const [allUsers, catalog, libraries, allVolumes, wishes] = await Promise.all([
    db
      .select({
        id: users.id,
        username: users.username,
        displayName: users.displayName,
        role: users.role,
        avatarColor: users.avatarColor,
      })
      .from(users),
    db.select().from(seriesCatalog),
    db.select().from(childSeries),
    db.select().from(volumes),
    db.select().from(wishlistItems),
  ]);

  const dateStr = new Date().toISOString().slice(0, 10);
  c.header('Content-Disposition', `attachment; filename="nakama-backup-${dateStr}.json"`);
  return c.json({
    exportedAt: new Date().toISOString(),
    app: 'Nakama',
    users: allUsers,
    seriesCatalog: catalog,
    childSeries: libraries,
    volumes: allVolumes,
    wishlistItems: wishes,
  });
});

import { Hono } from 'hono';
import { requireAuth, type AuthEnv } from '../auth/session';
import { getAniListMangaById, searchAniListManga } from '../services/anilist';

export const catalogRoutes = new Hono<AuthEnv>();

catalogRoutes.use('*', requireAuth);

catalogRoutes.get('/search', async (c) => {
  const q = (c.req.query('q') ?? '').trim();
  if (q.length < 2) {
    return c.json({ results: [] });
  }

  try {
    const results = await searchAniListManga(q);
    return c.json({ results });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erreur AniList';
    return c.json({ error: `Impossible de contacter AniList (${message})` }, 502);
  }
});

catalogRoutes.get('/anilist/:id', async (c) => {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) {
    return c.json({ error: 'Identifiant AniList invalide' }, 400);
  }

  try {
    const media = await getAniListMangaById(id);
    if (!media) {
      return c.json({ error: 'Série introuvable sur AniList' }, 404);
    }
    return c.json({ media });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erreur AniList';
    return c.json({ error: `Impossible de contacter AniList (${message})` }, 502);
  }
});

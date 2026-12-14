export interface AniListCharacter {
  anilistCharId: number;
  name: string;
  imageUrl: string | null;
}

export interface AniListMangaResult {
  anilistId: number;
  titleFr: string;
  titleOriginal: string | null;
  synopsis: string | null;
  coverUrl: string | null;
  statusFr: 'ONGOING' | 'FINISHED';
  volumes: number | null;
  characters: AniListCharacter[];
}

const ANILIST_ENDPOINT = 'https://graphql.anilist.co';

const SEARCH_MANGA_QUERY = `
query ($search: String, $page: Int, $perPage: Int) {
  Page(page: $page, perPage: $perPage) {
    media(search: $search, type: MANGA, sort: POPULARITY_DESC) {
      id
      title {
        romaji
        english
        native
      }
      description(asHtml: false)
      coverImage {
        extraLarge
        large
      }
      status
      volumes
    }
  }
}
`;

const MANGA_DETAIL_QUERY = `
query ($id: Int) {
  Media(id: $id, type: MANGA) {
    id
    title {
      romaji
      english
      native
    }
    description(asHtml: false)
    coverImage {
      extraLarge
      large
    }
    status
    volumes
    characters(sort: FAVOURITES_DESC, perPage: 15) {
      nodes {
        id
        name {
          full
        }
        image {
          large
        }
      }
    }
  }
}
`;

interface RawAniListMedia {
  id: number;
  title?: {
    romaji?: string | null;
    english?: string | null;
    native?: string | null;
  };
  description?: string | null;
  coverImage?: {
    extraLarge?: string | null;
    large?: string | null;
  };
  status?: string | null;
  volumes?: number | null;
  characters?: {
    nodes?: Array<{
      id: number;
      name?: { full?: string | null };
      image?: { large?: string | null };
    }>;
  };
}

function cleanSynopsis(raw: string | null | undefined): string | null {
  if (!raw) return null;
  return raw
    .replace(/<[^>]+>/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function mapMedia(media: RawAniListMedia): AniListMangaResult {
  const titleFr =
    media.title?.english || media.title?.romaji || media.title?.native || `Manga #${media.id}`;
  const titleOriginal = media.title?.native || media.title?.romaji || null;
  const statusFr = media.status === 'FINISHED' ? 'FINISHED' : 'ONGOING';

  const characters: AniListCharacter[] = (media.characters?.nodes ?? [])
    .filter((c) => Boolean(c.name?.full))
    .map((c) => ({
      anilistCharId: c.id,
      name: c.name!.full!,
      imageUrl: c.image?.large ?? null,
    }));

  return {
    anilistId: media.id,
    titleFr,
    titleOriginal,
    synopsis: cleanSynopsis(media.description),
    coverUrl: media.coverImage?.extraLarge || media.coverImage?.large || null,
    statusFr,
    volumes: media.volumes ?? null,
    characters,
  };
}

async function queryAniList<T>(query: string, variables: Record<string, unknown>): Promise<T> {
  const res = await fetch(ANILIST_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ query, variables }),
  });

  if (!res.ok) {
    throw new Error(`AniList HTTP ${res.status}`);
  }

  const json = (await res.json()) as { data?: T; errors?: Array<{ message: string }> };
  if (json.errors?.length) {
    throw new Error(json.errors[0].message);
  }
  if (!json.data) {
    throw new Error('Réponse AniList vide');
  }
  return json.data;
}

export async function searchAniListManga(search: string): Promise<AniListMangaResult[]> {
  const data = await queryAniList<{ Page?: { media?: RawAniListMedia[] } }>(SEARCH_MANGA_QUERY, {
    search,
    page: 1,
    perPage: 12,
  });
  return (data.Page?.media ?? []).map(mapMedia);
}

export async function getAniListMangaById(id: number): Promise<AniListMangaResult | null> {
  const data = await queryAniList<{ Media?: RawAniListMedia | null }>(MANGA_DETAIL_QUERY, { id });
  if (!data.Media) return null;
  return mapMedia(data.Media);
}

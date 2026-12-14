import { eq } from 'drizzle-orm';
import { getDb } from '../db';
import { isbnCache } from '../db/schema';

export interface IsbnMetadata {
  isbn13: string;
  title: string | null;
  publisher: string | null;
  coverUrl: string | null;
  detectedSeriesTitle: string | null;
  detectedVolumeNumber: number | null;
  detectedVariant: 'CLASSIC' | 'COLLECTOR' | 'PERFECT' | 'DOUBLE';
  source: 'google_books' | 'open_library' | 'bnf' | 'cache' | 'unknown';
}

export function normalizeIsbn13(raw: string): string | null {
  const cleaned = raw.replace(/[^0-9]/g, '');
  if (cleaned.length === 13 && (cleaned.startsWith('978') || cleaned.startsWith('979'))) {
    return cleaned;
  }
  return null;
}

export function parseTitleInfo(rawTitle: string): {
  seriesTitle: string;
  volumeNumber: number | null;
  variant: 'CLASSIC' | 'COLLECTOR' | 'PERFECT' | 'DOUBLE';
} {
  const lower = rawTitle.toLowerCase();
  let variant: 'CLASSIC' | 'COLLECTOR' | 'PERFECT' | 'DOUBLE' = 'CLASSIC';
  if (lower.includes('collector') || lower.includes('limitée') || lower.includes('limitee')) {
    variant = 'COLLECTOR';
  } else if (lower.includes('perfect') || lower.includes('prestige') || lower.includes('deluxe')) {
    variant = 'PERFECT';
  } else if (lower.includes('double') || lower.includes('omnibus')) {
    variant = 'DOUBLE';
  }

  let volumeNumber: number | null = null;
  let seriesTitle = rawTitle;

  const patterns = [
    /(?:tome|t\.|vol\.?|volume|#)\s*0*(\d{1,3})\b/i,
    /\s+-\s+0*(\d{1,3})\b/,
    /\s+0*(\d{1,3})$/,
  ];

  for (const regex of patterns) {
    const match = rawTitle.match(regex);
    if (match && match[1]) {
      const num = Number(match[1]);
      if (Number.isInteger(num) && num >= 0 && num <= 500) {
        volumeNumber = num;
        seriesTitle = rawTitle.slice(0, match.index).replace(/[\s\-:,–]+$/, '').trim();
        break;
      }
    }
  }

  return {
    seriesTitle: seriesTitle || rawTitle.trim(),
    volumeNumber,
    variant,
  };
}

async function fetchGoogleBooks(isbn13: string): Promise<IsbnMetadata | null> {
  try {
    const res = await fetch(
      `https://www.googleapis.com/books/v1/volumes?q=isbn:${encodeURIComponent(isbn13)}`,
      { signal: AbortSignal.timeout(4500) },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      items?: Array<{
        volumeInfo?: {
          title?: string;
          subtitle?: string;
          publisher?: string;
          imageLinks?: { thumbnail?: string; smallThumbnail?: string };
        };
      }>;
    };
    const info = data.items?.[0]?.volumeInfo;
    if (!info?.title) return null;

    const fullTitle = info.subtitle ? `${info.title} ${info.subtitle}` : info.title;
    const parsed = parseTitleInfo(fullTitle);
    const rawCover = info.imageLinks?.thumbnail || info.imageLinks?.smallThumbnail || null;

    return {
      isbn13,
      title: info.title,
      publisher: info.publisher ?? null,
      coverUrl: rawCover ? rawCover.replace(/^http:\/\//, 'https://') : null,
      detectedSeriesTitle: parsed.seriesTitle,
      detectedVolumeNumber: parsed.volumeNumber,
      detectedVariant: parsed.variant,
      source: 'google_books',
    };
  } catch {
    return null;
  }
}

async function fetchOpenLibrary(isbn13: string): Promise<IsbnMetadata | null> {
  try {
    const res = await fetch(
      `https://openlibrary.org/api/books?bibkeys=ISBN:${encodeURIComponent(isbn13)}&format=json&jscmd=data`,
      { signal: AbortSignal.timeout(4500) },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as Record<
      string,
      {
        title?: string;
        publishers?: Array<{ name?: string }>;
        cover?: { medium?: string; large?: string };
      }
    >;
    const book = data[`ISBN:${isbn13}`];
    if (!book?.title) return null;

    const parsed = parseTitleInfo(book.title);
    return {
      isbn13,
      title: book.title,
      publisher: book.publishers?.[0]?.name ?? null,
      coverUrl: book.cover?.large || book.cover?.medium || null,
      detectedSeriesTitle: parsed.seriesTitle,
      detectedVolumeNumber: parsed.volumeNumber,
      detectedVariant: parsed.variant,
      source: 'open_library',
    };
  } catch {
    return null;
  }
}

async function fetchBnf(isbn13: string): Promise<IsbnMetadata | null> {
  try {
    const query = encodeURIComponent(`bib.isbn any "${isbn13}"`);
    const res = await fetch(
      `https://catalogue.bnf.fr/api/SRU?version=1.2&operation=searchRetrieve&query=${query}&maximumRecords=1`,
      { signal: AbortSignal.timeout(5000) },
    );
    if (!res.ok) return null;
    const xml = await res.text();
    const titleMatch = xml.match(/<dc:title>([^<]+)<\/dc:title>/i);
    if (!titleMatch?.[1]) return null;

    const rawTitle = titleMatch[1].replace(/\s*\/.*$/, '').trim();
    const pubMatch = xml.match(/<dc:publisher>([^<]+)<\/dc:publisher>/i);
    const parsed = parseTitleInfo(rawTitle);

    return {
      isbn13,
      title: rawTitle,
      publisher: pubMatch?.[1]?.trim() ?? null,
      coverUrl: null,
      detectedSeriesTitle: parsed.seriesTitle,
      detectedVolumeNumber: parsed.volumeNumber,
      detectedVariant: parsed.variant,
      source: 'bnf',
    };
  } catch {
    return null;
  }
}

export async function resolveIsbn13(rawIsbn: string): Promise<IsbnMetadata | null> {
  const isbn13 = normalizeIsbn13(rawIsbn);
  if (!isbn13) return null;

  const db = getDb();
  if (db) {
    try {
      const cached = await db
        .select()
        .from(isbnCache)
        .where(eq(isbnCache.isbn13, isbn13))
        .limit(1);
      if (cached[0] && cached[0].title) {
        return {
          isbn13,
          title: cached[0].title,
          publisher: cached[0].publisher,
          coverUrl: cached[0].coverUrl,
          detectedSeriesTitle: cached[0].detectedSeriesTitle,
          detectedVolumeNumber: cached[0].detectedVolumeNumber,
          detectedVariant: cached[0].detectedVariant,
          source: 'cache',
        };
      }
    } catch {
      // Cache read failure shouldn't block lookup
    }
  }

  const [googleRes, olRes, bnfRes] = await Promise.allSettled([
    fetchGoogleBooks(isbn13),
    fetchOpenLibrary(isbn13),
    fetchBnf(isbn13),
  ]);

  const candidates = [
    googleRes.status === 'fulfilled' ? googleRes.value : null,
    olRes.status === 'fulfilled' ? olRes.value : null,
    bnfRes.status === 'fulfilled' ? bnfRes.value : null,
  ].filter((c): c is IsbnMetadata => c !== null);

  const best = candidates[0];
  if (best) {
    // Enrich coverUrl from OpenLibrary if Google/BnF didn't have one
    if (!best.coverUrl) {
      const withCover = candidates.find((c) => Boolean(c.coverUrl));
      if (withCover) best.coverUrl = withCover.coverUrl;
    }

    if (db) {
      await db
        .insert(isbnCache)
        .values({
          isbn13,
          title: best.title?.slice(0, 255) ?? null,
          publisher: best.publisher?.slice(0, 120) ?? null,
          coverUrl: best.coverUrl?.slice(0, 512) ?? null,
          detectedSeriesTitle: best.detectedSeriesTitle?.slice(0, 255) ?? null,
          detectedVolumeNumber: best.detectedVolumeNumber,
          detectedVariant: best.detectedVariant,
          source: best.source,
        })
        .onDuplicateKeyUpdate({
          set: {
            title: best.title?.slice(0, 255) ?? null,
            publisher: best.publisher?.slice(0, 120) ?? null,
            coverUrl: best.coverUrl?.slice(0, 512) ?? null,
            detectedSeriesTitle: best.detectedSeriesTitle?.slice(0, 255) ?? null,
            detectedVolumeNumber: best.detectedVolumeNumber,
            detectedVariant: best.detectedVariant,
            source: best.source,
          },
        })
        .catch(() => {});
    }

    return best;
  }

  return {
    isbn13,
    title: null,
    publisher: null,
    coverUrl: null,
    detectedSeriesTitle: null,
    detectedVolumeNumber: null,
    detectedVariant: 'CLASSIC',
    source: 'unknown',
  };
}

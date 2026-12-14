import { describe, expect, it } from 'vitest';
import { normalizeIsbn13, parseTitleInfo } from '../services/isbn';
import {
  computeCollectionStats,
  findCoveringVolume,
  isSafeHttpUrl,
} from '../utils/validation';

describe('validation & collection stats', () => {
  it('validates only http and https URLs', () => {
    expect(isSafeHttpUrl('https://example.com/item')).toBe(true);
    expect(isSafeHttpUrl('http://localhost:3000')).toBe(true);
    expect(isSafeHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeHttpUrl('data:text/html,<script>')).toBe(false);
    expect(isSafeHttpUrl('not a url')).toBe(false);
  });

  it('computes collection stats including double volumes and gaps', () => {
    const vols = [
      { category: 'MAIN' as const, volumeNumber: 1, volumeNumberEnd: null, status: 'OWNED' as const },
      { category: 'MAIN' as const, volumeNumber: 2, volumeNumberEnd: 4, status: 'OWNED' as const },
      { category: 'MAIN' as const, volumeNumber: 6, volumeNumberEnd: null, status: 'LOANED' as const },
      { category: 'SPINOFF' as const, volumeNumber: 1, volumeNumberEnd: null, status: 'OWNED' as const },
    ];
    const stats = computeCollectionStats(vols, 10);
    expect(stats).toEqual({
      ownedCount: 5,
      maxOwned: 6,
      nextToBuy: 5,
    });
  });

  it('finds covering volume for double/omnibus ranges', () => {
    const vols = [
      {
        id: 10,
        category: 'MAIN' as const,
        volumeNumber: 3,
        volumeNumberEnd: 4,
        status: 'OWNED' as const,
        secretGiftStatus: 'NONE' as const,
        secretBoughtByUserId: null,
        editionVariant: 'DOUBLE' as const,
        wantedAsCollector: false,
      },
      {
        id: 11,
        category: 'SPINOFF' as const,
        volumeNumber: 3,
        volumeNumberEnd: null,
        status: 'OWNED' as const,
        secretGiftStatus: 'NONE' as const,
        secretBoughtByUserId: null,
        editionVariant: 'CLASSIC' as const,
        wantedAsCollector: false,
      },
    ];
    expect(findCoveringVolume(vols, 3)?.id).toBe(10);
    expect(findCoveringVolume(vols, 4)?.id).toBe(10);
    expect(findCoveringVolume(vols, 5)).toBeUndefined();
  });
});

describe('ISBN normalization & title parsing', () => {
  it('normalizes valid 978/979 ISBN-13 and rejects invalid ones', () => {
    expect(normalizeIsbn13('978-2-7234-9253-9')).toBe('9782723492539');
    expect(normalizeIsbn13('9791032712345')).toBe('9791032712345');
    expect(normalizeIsbn13('1234567890123')).toBeNull();
    expect(normalizeIsbn13('97827234')).toBeNull();
  });

  it('extracts series title, volume number, and edition variant', () => {
    expect(parseTitleInfo('One Piece Tome 105')).toEqual({
      seriesTitle: 'One Piece',
      volumeNumber: 105,
      variant: 'CLASSIC',
    });
    expect(parseTitleInfo('Demon Slayer T.03 Édition Collector')).toEqual({
      seriesTitle: 'Demon Slayer',
      volumeNumber: 3,
      variant: 'COLLECTOR',
    });
    expect(parseTitleInfo('Fullmetal Alchemist Perfect - 02')).toEqual({
      seriesTitle: 'Fullmetal Alchemist Perfect',
      volumeNumber: 2,
      variant: 'PERFECT',
    });
  });
});

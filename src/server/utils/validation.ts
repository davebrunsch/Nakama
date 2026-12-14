import { z } from 'zod';
import type { volumes } from '../db/schema';

export function isSafeHttpUrl(val: string): boolean {
  try {
    const u = new URL(val);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

export const safeHttpUrlSchema = z
  .string()
  .trim()
  .max(512)
  .refine((v) => v === '' || isSafeHttpUrl(v), {
    message: 'URL invalide (http:// ou https:// requis)',
  })
  .transform((v) => (v === '' ? null : v))
  .nullable()
  .optional();

export type VolumeRow = typeof volumes.$inferSelect;

export function findCoveringVolume(
  seriesVolumes: Array<Pick<VolumeRow, 'id' | 'category' | 'volumeNumber' | 'volumeNumberEnd' | 'status' | 'secretGiftStatus' | 'secretBoughtByUserId' | 'editionVariant' | 'wantedAsCollector'>>,
  targetVolume: number,
) {
  return seriesVolumes.find((v) => {
    if (v.category !== 'MAIN') return false;
    const end = v.volumeNumberEnd && v.volumeNumberEnd >= v.volumeNumber ? v.volumeNumberEnd : v.volumeNumber;
    return targetVolume >= v.volumeNumber && targetVolume <= end;
  });
}

export function computeCollectionStats(
  seriesVolumes: Array<Pick<VolumeRow, 'category' | 'volumeNumber' | 'volumeNumberEnd' | 'status'>>,
  totalVolumesEditionFr: number,
) {
  const covered = new Set<number>();
  let maxOwned = 0;

  for (const v of seriesVolumes) {
    if (v.category !== 'MAIN') continue;
    if (v.status === 'OWNED' || v.status === 'LOANED') {
      const end = v.volumeNumberEnd && v.volumeNumberEnd >= v.volumeNumber ? v.volumeNumberEnd : v.volumeNumber;
      for (let n = v.volumeNumber; n <= end; n++) {
        covered.add(n);
        if (n > maxOwned) maxOwned = n;
      }
    }
  }

  const upperBound = totalVolumesEditionFr > 0 ? totalVolumesEditionFr : maxOwned + 1;
  let nextToBuy: number | null = null;
  for (let n = 1; n <= upperBound; n++) {
    if (!covered.has(n)) {
      nextToBuy = n;
      break;
    }
  }

  return {
    ownedCount: covered.size,
    maxOwned,
    nextToBuy,
  };
}

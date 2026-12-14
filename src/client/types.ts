export type UserRole = 'PARENT' | 'CHILD';

export interface SafeUser {
  id: number;
  username: string;
  displayName: string;
  role: UserRole;
  avatarColor: string;
  totpEnabled?: boolean;
}

export type TabId = 'library' | 'scanner' | 'loans' | 'shopping' | 'family';

export type TrackedEdition = 'CLASSIC' | 'PERFECT' | 'DOUBLE' | 'COLOSSAL';
export type EditionVariant = 'CLASSIC' | 'COLLECTOR' | 'PERFECT' | 'DOUBLE';
export type VolumeCategory = 'MAIN' | 'SPINOFF' | 'GUIDEBOOK' | 'NOVEL' | 'BOXSET';
export type VolumeStatus = 'OWNED' | 'MISSING' | 'LOANED';
export type SeriesLocation = 'PAPA' | 'MAMAN' | 'SHARED';

export interface ChildProfile {
  id: number;
  username: string;
  displayName: string;
  role: UserRole;
  avatarColor: string;
  isOwn: boolean;
  canEdit: boolean;
}

export interface LibrarySeriesItem {
  id: number;
  childId: number;
  childDisplayName?: string;
  childAvatarColor?: string;
  seriesCatalogId: number;
  trackedEdition: TrackedEdition;
  totalVolumesEditionFr: number;
  lastReadVolume: number;
  trackingStatus: 'ACTIVE' | 'PAUSED' | 'COMPLETED';
  location: SeriesLocation;
  rating?: number | null;
  review?: string | null;
  customTitleFr?: string | null;
  catalogTitleFr?: string;
  titleFr: string;
  titleOriginal: string | null;
  synopsis?: string | null;
  coverUrl: string | null;
  statusFr: 'ONGOING' | 'FINISHED';
  publisherFr: string | null;
  ownedCount: number;
  maxOwned: number;
  nextToBuy: number | null;
  spinoffCount?: number;
}

export interface VolumeItem {
  id: number;
  childSeriesId: number;
  category: VolumeCategory;
  volumeNumber: number;
  volumeNumberEnd: number | null;
  editionVariant: EditionVariant;
  wantedAsCollector: boolean;
  customTitle: string | null;
  isbn13: string | null;
  coverUrl: string | null;
  notes: string | null;
  status: VolumeStatus;
  isRead?: boolean;
  loanedToUserId: number | null;
  loanedToName: string | null;
  loanedAt: string | null;
  secretGiftStatus?: 'NONE' | 'SPOTTED' | 'BOUGHT_SECRET';
  secretBoughtByUserId?: number | null;
}

export interface AniListSearchResult {
  anilistId: number;
  titleFr: string;
  titleOriginal: string | null;
  synopsis: string | null;
  coverUrl: string | null;
  statusFr: 'ONGOING' | 'FINISHED';
  volumes: number | null;
}

export const EDITION_LABELS: Record<TrackedEdition, string> = {
  CLASSIC: 'Classique',
  PERFECT: 'Perfect / Prestige',
  DOUBLE: 'Double / Omnibus',
  COLOSSAL: 'Colossale',
};

export const LOCATION_LABELS: Record<SeriesLocation, string> = {
  PAPA: 'Chez Papa',
  MAMAN: 'Chez Maman',
  SHARED: 'Partagé',
};

export const VOLUME_CATEGORY_LABELS: Record<VolumeCategory, string> = {
  MAIN: 'Série principale',
  SPINOFF: 'Spin-off / T.0',
  GUIDEBOOK: 'Guidebook',
  NOVEL: 'Roman',
  BOXSET: 'Coffret',
};

export const VOLUME_STATUS_LABELS: Record<VolumeStatus, string> = {
  OWNED: 'Possédé',
  MISSING: 'Manquant',
  LOANED: 'Prêté',
};

export const EDITION_VARIANT_LABELS: Record<EditionVariant, string> = {
  CLASSIC: 'Classique',
  COLLECTOR: 'Collector',
  PERFECT: 'Perfect',
  DOUBLE: 'Double',
};


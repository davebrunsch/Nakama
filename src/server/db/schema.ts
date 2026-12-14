import {
  boolean,
  datetime,
  double,
  int,
  mysqlEnum,
  mysqlTable,
  text,
  timestamp,
  varchar,
} from 'drizzle-orm/mysql-core';

export const users = mysqlTable('users', {
  id: int('id').autoincrement().primaryKey(),
  username: varchar('username', { length: 64 }).notNull().unique(),
  displayName: varchar('display_name', { length: 120 }).notNull(),
  passwordHash: varchar('password_hash', { length: 255 }).notNull(),
  role: mysqlEnum('role', ['PARENT', 'CHILD']).notNull(),
  avatarColor: varchar('avatar_color', { length: 32 }).notNull().default('#6366f1'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const sessions = mysqlTable('sessions', {
  tokenHash: varchar('token_hash', { length: 64 }).primaryKey(),
  userId: int('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  expiresAt: datetime('expires_at').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const seriesCatalog = mysqlTable('series_catalog', {
  id: int('id').autoincrement().primaryKey(),
  anilistId: int('anilist_id').unique(),
  titleFr: varchar('title_fr', { length: 255 }).notNull(),
  titleOriginal: varchar('title_original', { length: 255 }),
  synopsis: text('synopsis'),
  coverUrl: varchar('cover_url', { length: 512 }),
  statusFr: mysqlEnum('status_fr', ['ONGOING', 'FINISHED']).notNull().default('ONGOING'),
  publisherFr: varchar('publisher_fr', { length: 120 }),
});

export const childSeries = mysqlTable('child_series', {
  id: int('id').autoincrement().primaryKey(),
  childId: int('child_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  seriesCatalogId: int('series_catalog_id')
    .notNull()
    .references(() => seriesCatalog.id, { onDelete: 'cascade' }),
  trackedEdition: mysqlEnum('tracked_edition', ['CLASSIC', 'PERFECT', 'DOUBLE', 'COLOSSAL'])
    .notNull()
    .default('CLASSIC'),
  totalVolumesEditionFr: int('total_volumes_edition_fr').notNull().default(0),
  lastReadVolume: int('last_read_volume').notNull().default(0),
  trackingStatus: mysqlEnum('tracking_status', ['ACTIVE', 'PAUSED', 'COMPLETED'])
    .notNull()
    .default('ACTIVE'),
});

export const volumes = mysqlTable('volumes', {
  id: int('id').autoincrement().primaryKey(),
  childSeriesId: int('child_series_id')
    .notNull()
    .references(() => childSeries.id, { onDelete: 'cascade' }),
  category: mysqlEnum('category', ['MAIN', 'SPINOFF', 'GUIDEBOOK', 'NOVEL', 'BOXSET'])
    .notNull()
    .default('MAIN'),
  volumeNumber: int('volume_number').notNull(),
  volumeNumberEnd: int('volume_number_end'),
  editionVariant: mysqlEnum('edition_variant', ['CLASSIC', 'COLLECTOR', 'PERFECT', 'DOUBLE'])
    .notNull()
    .default('CLASSIC'),
  wantedAsCollector: boolean('wanted_as_collector').notNull().default(false),
  customTitle: varchar('custom_title', { length: 255 }),
  isbn13: varchar('isbn13', { length: 20 }),
  coverUrl: varchar('cover_url', { length: 512 }),
  notes: text('notes'),
  status: mysqlEnum('status', ['OWNED', 'MISSING', 'LOANED']).notNull().default('MISSING'),
  loanedToUserId: int('loaned_to_user_id').references(() => users.id, { onDelete: 'set null' }),
  loanedToName: varchar('loaned_to_name', { length: 120 }),
  loanedAt: datetime('loaned_at'),
  secretGiftStatus: mysqlEnum('secret_gift_status', ['NONE', 'SPOTTED', 'BOUGHT_SECRET'])
    .notNull()
    .default('NONE'),
  secretBoughtByUserId: int('secret_bought_by_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
});

export const charactersCatalog = mysqlTable('characters_catalog', {
  id: int('id').autoincrement().primaryKey(),
  seriesCatalogId: int('series_catalog_id')
    .notNull()
    .references(() => seriesCatalog.id, { onDelete: 'cascade' }),
  anilistCharId: int('anilist_char_id').notNull(),
  name: varchar('name', { length: 160 }).notNull(),
  imageUrl: varchar('image_url', { length: 512 }),
});

export const favoriteCharacters = mysqlTable('favorite_characters', {
  id: int('id').autoincrement().primaryKey(),
  childSeriesId: int('child_series_id')
    .notNull()
    .references(() => childSeries.id, { onDelete: 'cascade' }),
  characterCatalogId: int('character_catalog_id')
    .notNull()
    .references(() => charactersCatalog.id, { onDelete: 'cascade' }),
  rank: int('rank').notNull(),
});

export const wishlistItems = mysqlTable('wishlist_items', {
  id: int('id').autoincrement().primaryKey(),
  childId: int('child_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  seriesCatalogId: int('series_catalog_id').references(() => seriesCatalog.id, {
    onDelete: 'set null',
  }),
  characterCatalogId: int('character_catalog_id').references(() => charactersCatalog.id, {
    onDelete: 'set null',
  }),
  title: varchar('title', { length: 255 }).notNull(),
  imageUrl: varchar('image_url', { length: 512 }),
  childNotes: text('child_notes'),
  isParentSecret: boolean('is_parent_secret').notNull().default(false),
  giftStatus: mysqlEnum('gift_status', ['IDEA', 'SPOTTED', 'BOUGHT', 'GIFTED'])
    .notNull()
    .default('IDEA'),
  handledByParentId: int('handled_by_parent_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  estimatedPrice: double('estimated_price'),
  merchantUrl: varchar('merchant_url', { length: 512 }),
  parentNotes: text('parent_notes'),
});

export type User = typeof users.$inferSelect;
export type UserRole = User['role'];

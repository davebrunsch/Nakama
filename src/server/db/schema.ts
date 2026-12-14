import {
  boolean,
  datetime,
  double,
  foreignKey,
  index,
  int,
  mysqlEnum,
  mysqlTable,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';

export const users = mysqlTable('users', {
  id: int('id').autoincrement().primaryKey(),
  username: varchar('username', { length: 64 }).notNull().unique(),
  displayName: varchar('display_name', { length: 120 }).notNull(),
  passwordHash: varchar('password_hash', { length: 255 }).notNull(),
  role: mysqlEnum('role', ['PARENT', 'CHILD']).notNull(),
  avatarColor: varchar('avatar_color', { length: 32 }).notNull().default('#6366f1'),
  totpSecret: varchar('totp_secret', { length: 255 }),
  totpEnabled: boolean('totp_enabled').notNull().default(false),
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
  customTitleFr: varchar('custom_title_fr', { length: 255 }),
  trackedEdition: mysqlEnum('tracked_edition', ['CLASSIC', 'PERFECT', 'DOUBLE', 'COLOSSAL'])
    .notNull()
    .default('CLASSIC'),
  totalVolumesEditionFr: int('total_volumes_edition_fr').notNull().default(0),
  lastReadVolume: int('last_read_volume').notNull().default(0),
  trackingStatus: mysqlEnum('tracking_status', ['ACTIVE', 'PAUSED', 'COMPLETED'])
    .notNull()
    .default('ACTIVE'),
  location: mysqlEnum('location', ['PAPA', 'MAMAN', 'SHARED']).notNull().default('PAPA'),
  rating: int('rating'),
  review: text('review'),
});

export const volumes = mysqlTable(
  'volumes',
  {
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
    isRead: boolean('is_read').notNull().default(false),
    loanedToUserId: int('loaned_to_user_id').references(() => users.id, { onDelete: 'set null' }),
    loanedToName: varchar('loaned_to_name', { length: 120 }),
    loanedAt: datetime('loaned_at'),
    secretGiftStatus: mysqlEnum('secret_gift_status', ['NONE', 'SPOTTED', 'BOUGHT_SECRET'])
      .notNull()
      .default('NONE'),
    secretBoughtByUserId: int('secret_bought_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
  },
  (table) => [
    index('idx_volumes_isbn13').on(table.isbn13),
    index('idx_volumes_series_cat_num').on(table.childSeriesId, table.category, table.volumeNumber),
  ],
);

export const charactersCatalog = mysqlTable('characters_catalog', {
  id: int('id').autoincrement().primaryKey(),
  seriesCatalogId: int('series_catalog_id')
    .notNull()
    .references(() => seriesCatalog.id, { onDelete: 'cascade' }),
  anilistCharId: int('anilist_char_id').notNull(),
  name: varchar('name', { length: 160 }).notNull(),
  imageUrl: varchar('image_url', { length: 512 }),
});

export const favoriteCharacters = mysqlTable(
  'favorite_characters',
  {
    id: int('id').autoincrement().primaryKey(),
    childSeriesId: int('child_series_id').notNull(),
    characterCatalogId: int('character_catalog_id').notNull(),
    rank: int('rank').notNull(),
  },
  (table) => [
    foreignKey({
      name: 'fk_fav_chars_series',
      columns: [table.childSeriesId],
      foreignColumns: [childSeries.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'fk_fav_chars_char',
      columns: [table.characterCatalogId],
      foreignColumns: [charactersCatalog.id],
    }).onDelete('cascade'),
    uniqueIndex('uniq_fav_chars_rank').on(table.childSeriesId, table.rank),
  ],
);

export const wishlistItems = mysqlTable(
  'wishlist_items',
  {
    id: int('id').autoincrement().primaryKey(),
    childId: int('child_id').notNull(),
    seriesCatalogId: int('series_catalog_id'),
    characterCatalogId: int('character_catalog_id'),
    title: varchar('title', { length: 255 }).notNull(),
    imageUrl: varchar('image_url', { length: 512 }),
    childNotes: text('child_notes'),
    isParentSecret: boolean('is_parent_secret').notNull().default(false),
    giftStatus: mysqlEnum('gift_status', ['IDEA', 'SPOTTED', 'BOUGHT', 'GIFTED'])
      .notNull()
      .default('IDEA'),
    handledByParentId: int('handled_by_parent_id'),
    estimatedPrice: double('estimated_price'),
    merchantUrl: varchar('merchant_url', { length: 512 }),
    parentNotes: text('parent_notes'),
  },
  (table) => [
    foreignKey({
      name: 'fk_wishlist_child',
      columns: [table.childId],
      foreignColumns: [users.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'fk_wishlist_series',
      columns: [table.seriesCatalogId],
      foreignColumns: [seriesCatalog.id],
    }).onDelete('set null'),
    foreignKey({
      name: 'fk_wishlist_char',
      columns: [table.characterCatalogId],
      foreignColumns: [charactersCatalog.id],
    }).onDelete('set null'),
    foreignKey({
      name: 'fk_wishlist_parent',
      columns: [table.handledByParentId],
      foreignColumns: [users.id],
    }).onDelete('set null'),
  ],
);

export const shareLinks = mysqlTable(
  'share_links',
  {
    id: int('id').autoincrement().primaryKey(),
    token: varchar('token', { length: 64 }).notNull().unique(),
    childId: int('child_id').notNull(),
    createdByParentId: int('created_by_parent_id').notNull(),
    label: varchar('label', { length: 120 }).notNull(),
    expiresAt: datetime('expires_at').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    foreignKey({
      name: 'fk_share_child',
      columns: [table.childId],
      foreignColumns: [users.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'fk_share_parent',
      columns: [table.createdByParentId],
      foreignColumns: [users.id],
    }).onDelete('cascade'),
  ],
);

export const giftReservations = mysqlTable(
  'gift_reservations',
  {
    id: int('id').autoincrement().primaryKey(),
    shareLinkId: int('share_link_id').notNull(),
    childId: int('child_id').notNull(),
    itemType: mysqlEnum('item_type', ['VOLUME', 'WISHLIST']).notNull(),
    childSeriesId: int('child_series_id'),
    volumeNumber: int('volume_number'),
    wishlistItemId: int('wishlist_item_id'),
    reservedByName: varchar('reserved_by_name', { length: 120 }).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    foreignKey({
      name: 'fk_res_share',
      columns: [table.shareLinkId],
      foreignColumns: [shareLinks.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'fk_res_child',
      columns: [table.childId],
      foreignColumns: [users.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'fk_res_series',
      columns: [table.childSeriesId],
      foreignColumns: [childSeries.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'fk_res_wishlist',
      columns: [table.wishlistItemId],
      foreignColumns: [wishlistItems.id],
    }).onDelete('cascade'),
  ],
);

export const isbnCache = mysqlTable('isbn_cache', {
  isbn13: varchar('isbn13', { length: 20 }).primaryKey(),
  title: varchar('title', { length: 255 }),
  publisher: varchar('publisher', { length: 120 }),
  coverUrl: varchar('cover_url', { length: 512 }),
  detectedSeriesTitle: varchar('detected_series_title', { length: 255 }),
  detectedVolumeNumber: int('detected_volume_number'),
  detectedVariant: mysqlEnum('detected_variant', ['CLASSIC', 'COLLECTOR', 'PERFECT', 'DOUBLE'])
    .notNull()
    .default('CLASSIC'),
  source: varchar('source', { length: 32 }).notNull().default('unknown'),
  updatedAt: timestamp('updated_at').defaultNow().onUpdateNow().notNull(),
});

export const authAuditLogs = mysqlTable(
  'auth_audit_logs',
  {
    id: int('id').autoincrement().primaryKey(),
    userId: int('user_id').references(() => users.id, { onDelete: 'set null' }),
    username: varchar('username', { length: 64 }).notNull(),
    action: varchar('action', { length: 40 }).notNull(),
    success: boolean('success').notNull().default(true),
    ip: varchar('ip', { length: 64 }).notNull(),
    userAgent: varchar('user_agent', { length: 255 }),
    detail: varchar('detail', { length: 255 }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_audit_created_at').on(table.createdAt)],
);

export type User = typeof users.$inferSelect;
export type UserRole = User['role'];

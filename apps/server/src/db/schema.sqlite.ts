// SQLite schema. Must stay column-for-column identical to schema.pg.ts (a unit test checks this).
import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

const ts = (name: string) => integer(name, { mode: 'timestamp_ms' });
const bool = (name: string) => integer(name, { mode: 'boolean' });

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  username: text('username').notNull().unique(),
  email: text('email').unique(),
  /** Set by an admin or verified by the OIDC provider (trusted for SSO matching) vs. self-entered (not trusted). */
  emailVerified: bool('email_verified').notNull().default(true),
  displayName: text('display_name').notNull(),
  passwordHash: text('password_hash'),
  isAdmin: bool('is_admin').notNull().default(false),
  mustChangePassword: bool('must_change_password').notNull().default(false),
  /** PayloadUUID of this user's profile; stable so installs replace the previous one. */
  profileUuid: text('profile_uuid').notNull(),
  createdAt: ts('created_at').notNull(),
  lastLoginAt: ts('last_login_at'),
});

export const oidcIdentities = sqliteTable(
  'oidc_identities',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    issuer: text('issuer').notNull(),
    subject: text('subject').notNull(),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [uniqueIndex('oidc_identities_issuer_subject').on(t.issuer, t.subject)],
);

export const sessions = sqliteTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    createdAt: ts('created_at').notNull(),
    expiresAt: ts('expires_at').notNull(),
    lastSeenAt: ts('last_seen_at').notNull(),
    userAgent: text('user_agent'),
    ip: text('ip'),
    /** Started by SSO: a pending temporary password doesn't block this session. */
    viaOidc: bool('via_oidc').notNull().default(false),
  },
  (t) => [index('sessions_user').on(t.userId)],
);

export const groups = sqliteTable('groups', {
  id: text('id').primaryKey(),
  name: text('name').notNull().unique(),
  createdAt: ts('created_at').notNull(),
});

export const groupMembers = sqliteTable(
  'group_members',
  {
    groupId: text('group_id').notNull().references(() => groups.id, { onDelete: 'cascade' }),
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    /** Added from the user's OIDC groups (removed when they leave that group) vs. by an admin (never touched by SSO). */
    viaOidc: bool('via_oidc').notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.groupId, t.userId] }), index('group_members_user').on(t.userId)],
);

export const icons = sqliteTable('icons', {
  id: text('id').primaryKey(),
  /** sha256 of the uploaded PNG (file: icons/<sha>.png). */
  originalSha: text('original_sha').notNull(),
  /** sha256 of the rendered 512×512 PNG (file: icons/<sha>.png). */
  renderedSha: text('rendered_sha').notNull(),
  background: text('background').notNull(),
  padding: real('padding').notNull(),
  transparent: bool('transparent').notNull(),
  createdAt: ts('created_at').notNull(),
  updatedAt: ts('updated_at').notNull(),
});

export const clips = sqliteTable('clips', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  url: text('url').notNull(),
  description: text('description'),
  fullScreen: bool('full_screen').notNull().default(true),
  isRemovable: bool('is_removable').notNull().default(true),
  iconId: text('icon_id').references(() => icons.id, { onDelete: 'set null' }),
  /** PayloadUUID of the web clip; generated once so updates replace instead of duplicating. */
  payloadUuid: text('payload_uuid').notNull(),
  /** Optional native app offered instead of the web clip (e.g. Streamyfin for Jellyfin). */
  suggestedAppName: text('suggested_app_name'),
  suggestedAppUrl: text('suggested_app_url'),
  suggestedAppNote: text('suggested_app_note'),
  createdAt: ts('created_at').notNull(),
  updatedAt: ts('updated_at').notNull(),
});

export const bundles = sqliteTable('bundles', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  description: text('description'),
  createdAt: ts('created_at').notNull(),
});

export const bundleClips = sqliteTable(
  'bundle_clips',
  {
    bundleId: text('bundle_id').notNull().references(() => bundles.id, { onDelete: 'cascade' }),
    clipId: text('clip_id').notNull().references(() => clips.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
  },
  (t) => [primaryKey({ columns: [t.bundleId, t.clipId] }), index('bundle_clips_clip').on(t.clipId)],
);

/** Polymorphic (no FKs): cleaned up by the services when a user, group, clip or bundle is deleted. */
export const grants = sqliteTable(
  'grants',
  {
    id: text('id').primaryKey(),
    subjectType: text('subject_type', { enum: ['user', 'group'] }).notNull(),
    subjectId: text('subject_id').notNull(),
    targetType: text('target_type', { enum: ['clip', 'bundle'] }).notNull(),
    targetId: text('target_id').notNull(),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [
    uniqueIndex('grants_unique').on(t.subjectType, t.subjectId, t.targetType, t.targetId),
    index('grants_target').on(t.targetType, t.targetId),
  ],
);

export const selections = sqliteTable('selections', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  /** JSON string[] of bundle slugs (may include "all"). */
  bundles: text('bundles').notNull(),
  /** JSON string[] of clip ids. */
  optOut: text('opt_out').notNull(),
  /** JSON string[] of clip ids wanted as web clips despite a suggested app. */
  optIn: text('opt_in').notNull().default('[]'),
  updatedAt: ts('updated_at').notNull(),
  lastInstallAt: ts('last_install_at'),
  lastInstallFingerprint: text('last_install_fingerprint'),
});

export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

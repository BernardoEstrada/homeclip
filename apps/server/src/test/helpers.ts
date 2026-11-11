import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { GrantsService } from '../access/grants.service.js';
import { AuthService } from '../auth/auth.service.js';
import { BundlesService } from '../bundles/bundles.service.js';
import { ClipsService } from '../clips/clips.service.js';
import { Signer } from '../common/crypto.js';
import { loadConfig } from '../config/config.js';
import { type Database, openDatabase } from '../db/database.js';
import { GroupsService } from '../groups/groups.service.js';
import { IconsService } from '../icons/icons.service.js';
import { ProfilesService } from '../profiles/profiles.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { UsersService } from '../users/users.service.js';

/**
 * Wires the real services against a throwaway database (SQLite in a temp dir, or Postgres when
 * TEST_DATABASE_URL is set — CI runs both).
 */
export async function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'homeclip-test-'));
  const config = loadConfig({
    SESSION_SECRET: 'test-secret-test-secret-test-secret-12',
    DATA_DIR: dir,
    CLIENT_DIR: join(dir, 'client'),
    ...(process.env.TEST_DATABASE_URL ? { DATABASE_URL: process.env.TEST_DATABASE_URL } : {}),
  });
  const database = await openDatabase(config.database, true);
  if (database.dialect === 'postgres') await truncateAll(database);
  const signer = new Signer(config.sessionSecret);
  const auth = new AuthService(database, config);
  const grants = new GrantsService(database);
  const users = new UsersService(database, config, auth, grants);
  const groups = new GroupsService(database, grants);
  const icons = new IconsService(database, config);
  await icons.onModuleInit();
  const clips = new ClipsService(database, icons, grants);
  const bundles = new BundlesService(database, grants);
  const settings = new SettingsService(database);
  const profiles = new ProfilesService(database, clips, bundles, grants, users, icons, settings, signer);

  const user = (username: string, isAdmin = false) =>
    users.insert({ username, displayName: username[0]!.toUpperCase() + username.slice(1), isAdmin, mustChangePassword: false });

  const clip = (name: string, extra: { iconId?: string } = {}) =>
    clips.create({ name, url: `https://${name.toLowerCase()}.example.com`, fullScreen: true, isRemovable: true, ...extra });

  return { config, database, signer, auth, grants, users, groups, icons, clips, bundles, settings, profiles, user, clip, close: () => database.close() };
}

/** A PNG test image: a coloured square, optionally with a transparent margin. */
export function testPng(opts: { size?: number; color?: string; transparentMargin?: number } = {}) {
  const size = opts.size ?? 200;
  const margin = opts.transparentMargin ?? 0;
  const inner = size - margin * 2;
  return sharp({ create: { width: size, height: size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([
      {
        input: { create: { width: inner, height: inner, channels: 4, background: opts.color ?? '#3366cc' } },
        left: margin,
        top: margin,
      },
    ])
    .png()
    .toBuffer();
}

async function truncateAll(database: Database) {
  const pool = (database.db as unknown as { $client: { query(sql: string): Promise<unknown> } }).$client;
  await pool.query(
    'TRUNCATE users, oidc_identities, sessions, groups, group_members, icons, clips, bundles, bundle_clips, grants, selections, settings CASCADE',
  );
}

import { readFileSync } from 'node:fs';
import { getTableConfig as pgTableConfig } from 'drizzle-orm/pg-core';
import { getTableConfig as sqliteTableConfig } from 'drizzle-orm/sqlite-core';
import { describe, expect, it } from 'vitest';
import { envSchema, loadConfig } from './config/config.js';
import { resolveFileEnv } from './config/secrets.js';
import * as pg from './db/schema.pg.js';
import * as sqlite from './db/schema.sqlite.js';

describe('schema parity', () => {
  it('SQLite and Postgres schemas have the same tables and columns', () => {
    const names = Object.keys(sqlite).sort();
    expect(Object.keys(pg).sort()).toEqual(names);
    for (const name of names) {
      const a = sqliteTableConfig(sqlite[name as keyof typeof sqlite] as never);
      const b = pgTableConfig(pg[name as keyof typeof pg] as never);
      expect(b.name).toBe(a.name);
      expect(b.columns.map((c) => [c.name, c.notNull]).sort()).toEqual(a.columns.map((c) => [c.name, c.notNull]).sort());
    }
  });
});

describe('config', () => {
  const base = { SESSION_SECRET: 'x'.repeat(32) };

  it('defaults to SQLite in DATA_DIR and Postgres with a postgres:// URL', () => {
    expect(loadConfig({ ...base, DATA_DIR: '/tmp/hc' }).database).toEqual({ dialect: 'sqlite', path: '/tmp/hc/homeclip.db' });
    expect(loadConfig({ ...base, DATABASE_URL: 'postgres://u:p@h/db' }).database.dialect).toBe('postgres');
  });

  it('secure cookies follow PUBLIC_URL', () => {
    expect(loadConfig({ ...base, PUBLIC_URL: 'https://x.dev' }).cookieSecure).toBe(true);
    expect(loadConfig({ ...base, PUBLIC_URL: 'http://x.dev' }).cookieSecure).toBe(false);
  });

  it('rejects bad combinations', () => {
    expect(() => loadConfig({})).toThrow('SESSION_SECRET');
    expect(() => loadConfig({ ...base, ADMIN_USERNAME: 'a' })).toThrow('ADMIN_PASSWORD');
    expect(() => loadConfig({ ...base, PASSWORD_LOGIN_ENABLED: 'false' })).toThrow('OIDC_ISSUER');
  });

  it('reads X__FILE / FILE__X secrets and refuses duplicates', () => {
    const read = (p: string) => `secret-from-${p}\n`;
    expect(resolveFileEnv({ A__FILE: '/a' }, read)).toEqual({ A: 'secret-from-/a' });
    expect(resolveFileEnv({ FILE__B: '/b' }, read)).toEqual({ B: 'secret-from-/b' });
    expect(() => resolveFileEnv({ C: '1', C__FILE: '/c' }, read)).toThrow('Set only one');
  });

  it('.env.example documents every variable', () => {
    const example = readFileSync(new URL('../../../.env.example', import.meta.url), 'utf8');
    const documented = new Set([...example.matchAll(/^#?\s*([A-Z][A-Z0-9_]+)=/gm)].map((m) => m[1]));
    const keys = Object.keys(envSchema.shape).filter((k) => k !== 'NODE_ENV');
    expect(keys.filter((k) => !documented.has(k))).toEqual([]);
  });
});

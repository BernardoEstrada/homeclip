import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { resolveFileEnv } from './secrets.js';

const bool = (fallback: boolean) =>
  z
    .string()
    .optional()
    .transform((v, ctx) => {
      if (v === undefined || v === '') return fallback;
      const s = v.toLowerCase();
      if (['1', 'true', 'yes', 'on'].includes(s)) return true;
      if (['0', 'false', 'no', 'off'].includes(s)) return false;
      ctx.addIssue({ code: 'custom', message: `Expected true/false, got "${v}"` });
      return z.NEVER;
    });

const url = z
  .string()
  .url()
  .transform((v) => v.replace(/\/+$/, ''));

/** Every variable the app reads. Keep `.env.example` in sync (a unit test compares the keys). */
export const envSchema = z
  .object({
    NODE_ENV: z.string().default('production'),
    SERVICE_NAME: z.string().min(1).default('Homeclip'),
    PUBLIC_URL: url.default('http://localhost:3000'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    HOST: z.string().default('0.0.0.0'),
    DATA_DIR: z.string().default('/data'),
    DATABASE_URL: z.string().optional(),
    SQLITE_PATH: z.string().optional(),
    MIGRATE_ON_START: bool(true),
    SESSION_SECRET: z.string().min(32, 'SESSION_SECRET must be at least 32 characters'),
    SESSION_TTL_DAYS: z.coerce.number().positive().default(30),
    COOKIE_SECURE: z.enum(['auto', 'true', 'false']).default('auto'),
    TRUST_PROXY: z.string().default('false'),
    ADMIN_USERNAME: z.string().optional(),
    ADMIN_PASSWORD: z.string().optional(),
    ADMIN_EMAIL: z.string().email().optional(),
    PASSWORD_LOGIN_ENABLED: bool(true),
    OIDC_ISSUER: url.optional(),
    OIDC_CLIENT_ID: z.string().optional(),
    OIDC_CLIENT_SECRET: z.string().optional(),
    OIDC_SCOPES: z.string().default('openid profile email groups'),
    OIDC_BUTTON_LABEL: z.string().default('SSO'),
    LOG_LEVEL: z.enum(['error', 'warn', 'log', 'debug', 'verbose']).default('log'),
    CLIENT_DIR: z.string().optional(),
  })
  .superRefine((env, ctx) => {
    if (env.OIDC_ISSUER && !env.OIDC_CLIENT_ID) {
      ctx.addIssue({ code: 'custom', path: ['OIDC_CLIENT_ID'], message: 'OIDC_ISSUER needs OIDC_CLIENT_ID' });
    }
    if (!!env.ADMIN_USERNAME !== !!env.ADMIN_PASSWORD) {
      ctx.addIssue({ code: 'custom', path: ['ADMIN_PASSWORD'], message: 'Set both ADMIN_USERNAME and ADMIN_PASSWORD' });
    }
    if (!env.PASSWORD_LOGIN_ENABLED && !env.OIDC_ISSUER) {
      ctx.addIssue({ code: 'custom', path: ['PASSWORD_LOGIN_ENABLED'], message: 'Disabling password sign-in needs OIDC_ISSUER' });
    }
  });

export type TrustProxy = boolean | number | string[];

function parseTrustProxy(value: string): TrustProxy {
  const v = value.trim().toLowerCase();
  if (v === 'true') return true;
  if (v === 'false' || v === '') return false;
  if (/^\d+$/.test(v)) return Number(v);
  return value.split(',').map((s) => s.trim());
}

export function loadConfig(rawEnv: Record<string, string | undefined> = process.env) {
  const env = resolveFileEnv(rawEnv);
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  - ${i.path.join('.') || 'config'}: ${i.message}`);
    throw new Error(`Invalid configuration:\n${lines.join('\n')}`);
  }
  const e = parsed.data;
  const dataDir = resolve(e.DATA_DIR);
  const isPostgres = !!e.DATABASE_URL && /^postgres(ql)?:\/\//.test(e.DATABASE_URL);
  const publicUrl = new URL(e.PUBLIC_URL);
  const here = dirname(fileURLToPath(import.meta.url));

  return {
    env: e.NODE_ENV,
    serviceName: e.SERVICE_NAME,
    publicUrl: e.PUBLIC_URL,
    publicOrigin: publicUrl.origin,
    port: e.PORT,
    host: e.HOST,
    dataDir,
    iconsDir: join(dataDir, 'icons'),
    database: isPostgres
      ? ({ dialect: 'postgres', url: e.DATABASE_URL! } as const)
      : ({ dialect: 'sqlite', path: resolve(e.SQLITE_PATH ?? join(dataDir, 'homeclip.db')) } as const),
    migrateOnStart: e.MIGRATE_ON_START,
    sessionSecret: e.SESSION_SECRET,
    sessionTtlMs: e.SESSION_TTL_DAYS * 86_400_000,
    cookieSecure: e.COOKIE_SECURE === 'auto' ? publicUrl.protocol === 'https:' : e.COOKIE_SECURE === 'true',
    trustProxy: parseTrustProxy(e.TRUST_PROXY),
    bootstrapAdmin: e.ADMIN_USERNAME
      ? { username: e.ADMIN_USERNAME, password: e.ADMIN_PASSWORD!, email: e.ADMIN_EMAIL ?? null }
      : null,
    passwordLogin: e.PASSWORD_LOGIN_ENABLED,
    oidc: e.OIDC_ISSUER
      ? {
          issuer: e.OIDC_ISSUER,
          clientId: e.OIDC_CLIENT_ID!,
          clientSecret: e.OIDC_CLIENT_SECRET ?? null,
          scopes: e.OIDC_SCOPES,
          buttonLabel: e.OIDC_BUTTON_LABEL,
        }
      : null,
    logLevel: e.LOG_LEVEL,
    clientDir: resolve(e.CLIENT_DIR ?? join(here, '..', '..', 'client')),
  };
}

export type AppConfig = ReturnType<typeof loadConfig>;

/** Injection token for the loaded config. */
export const CONFIG = Symbol('CONFIG');

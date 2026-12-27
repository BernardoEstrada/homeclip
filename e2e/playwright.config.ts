import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

// Runs against the production build: `yarn build` first. Each run gets a fresh SQLite database.
const port = Number(process.env.E2E_PORT ?? 3499);
const idpPort = Number(process.env.E2E_IDP_PORT ?? 3498);
const dataDir = mkdtempSync(join(tmpdir(), 'homeclip-e2e-'));
const baseURL = `http://localhost:${port}`;

export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: { baseURL, trace: 'retain-on-failure' },
  projects: [{ name: 'desktop', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: 'node mock-idp.mjs',
      url: `http://localhost:${idpPort}/jwks`,
      reuseExistingServer: false,
      env: { IDP_PORT: String(idpPort) },
    },
    {
      command: 'node ../apps/server/dist/main.js',
      url: `${baseURL}/api/health`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        PORT: String(port),
        PUBLIC_URL: baseURL,
        DATA_DIR: dataDir,
        CLIENT_DIR: '../apps/web/dist',
        SESSION_SECRET: 'e2e-secret-e2e-secret-e2e-secret-1234',
        ADMIN_USERNAME: 'admin',
        ADMIN_PASSWORD: 'correct-horse-1',
        LOG_LEVEL: 'warn',
        OIDC_ISSUER: `http://localhost:${idpPort}`,
        OIDC_CLIENT_ID: 'homeclip',
        OIDC_CLIENT_SECRET: 'e2e',
        OIDC_BUTTON_LABEL: 'Mock',
        ...(process.env.E2E_DATABASE_URL ? { DATABASE_URL: process.env.E2E_DATABASE_URL } : {}),
      },
    },
  ],
});

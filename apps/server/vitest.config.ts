import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // SWC keeps Nest's legacy decorators and decorator metadata working in tests.
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
    testTimeout: 20_000,
    // On Postgres every test file truncates and uses the same database, so they can't overlap.
    fileParallelism: !process.env.TEST_DATABASE_URL,
  },
});

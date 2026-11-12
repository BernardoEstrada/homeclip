import { chmodSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { assertWritableDir } from './data-dir.js';

describe('assertWritableDir', () => {
  it('creates and accepts a writable folder', () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'hc-data-')), 'nested');
    expect(() => assertWritableDir(dir)).not.toThrow();
  });

  it.skipIf(process.getuid?.() === 0)('explains how to fix a read-only folder', () => {
    const dir = mkdtempSync(join(tmpdir(), 'hc-ro-'));
    chmodSync(dir, 0o555);
    try {
      expect(() => assertWritableDir(dir)).toThrow(/not writable by uid:gid .*\n.*chown -R/);
    } finally {
      chmodSync(dir, 0o755);
    }
  });
});

import { accessSync, constants, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Fails fast, with a fix, when the data folder can't be written (SQLite would only say
 * "ConnectionFailed(... 14)"). The usual cause is a bind mount Docker created as root while the
 * container runs as uid 1000.
 */
export function assertWritableDir(dir: string): void {
  const who = typeof process.getuid === 'function' ? `${process.getuid()}:${process.getgid?.()}` : 'the app user';
  const fix = [
    `DATA_DIR "${dir}" is not writable by uid:gid ${who}.`,
    `Fix it on the host, e.g. \`sudo chown -R ${who} <host folder mounted at ${dir}>\`,`,
    'or run the container with a `user:` that owns the folder. See README → Data folder permissions.',
  ].join('\n');
  try {
    mkdirSync(dir, { recursive: true });
    accessSync(dir, constants.W_OK);
    // access() can be wrong on some network/overlay mounts; a real write is the reliable test.
    const probe = join(dir, `.write-test-${process.pid}`);
    writeFileSync(probe, '');
    rmSync(probe, { force: true });
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    throw new Error(`${fix}\n(${code ?? (err as Error).message})`, { cause: err });
  }
}

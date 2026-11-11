import { BadRequestException, Inject, Injectable, Logger, NotFoundException, type OnModuleInit } from '@nestjs/common';
import { ICON_MAX_UPLOAD_BYTES, type IconView } from '@homeclip/shared';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { eq, isNotNull, lt } from 'drizzle-orm';
import { newId, sha256Hex } from '../common/crypto.js';
import { type AppConfig, CONFIG } from '../config/config.js';
import { DATABASE, type Database, type Schema } from '../db/database.js';
import { analyzeIcon, renderIcon } from './render.js';

type IconRow = Schema['icons']['$inferSelect'];
const SHA = /^[a-f0-9]{64}$/;

export const iconFileUrl = (sha: string) => `/api/icons/file/${sha}.png`;

export const toIconView = (row: IconRow): IconView => ({
  id: row.id,
  background: row.background,
  padding: row.padding,
  url: iconFileUrl(row.renderedSha),
  originalUrl: iconFileUrl(row.originalSha),
  transparent: row.transparent,
});

/** Icon files live in DATA_DIR/icons as content-addressed PNGs (originals and renders). */
@Injectable()
export class IconsService implements OnModuleInit {
  private readonly logger = new Logger(IconsService.name);

  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(CONFIG) private readonly config: AppConfig,
  ) {}

  async onModuleInit() {
    await mkdir(this.config.iconsDir, { recursive: true });
  }

  private path(sha: string) {
    return join(this.config.iconsDir, `${sha}.png`);
  }

  private async store(buf: Buffer): Promise<string> {
    const sha = sha256Hex(buf);
    const tmp = join(this.config.iconsDir, `.${sha}.${process.pid}.tmp`);
    await writeFile(tmp, buf);
    await rename(tmp, this.path(sha));
    return sha;
  }

  async readFile(sha: string): Promise<Buffer> {
    if (!SHA.test(sha)) throw new NotFoundException();
    try {
      return await readFile(this.path(sha));
    } catch {
      throw new NotFoundException();
    }
  }

  async get(id: string): Promise<IconRow> {
    const { db, t } = this.database;
    const [row] = await db.select().from(t.icons).where(eq(t.icons.id, id)).limit(1);
    if (!row) throw new NotFoundException('Icon not found.');
    return row;
  }

  /** Stores an uploaded PNG and renders it with suggested (or given) background/padding. */
  async upload(buf: Buffer, params?: { background?: string; padding?: number }): Promise<IconView> {
    if (buf.length > ICON_MAX_UPLOAD_BYTES) throw new BadRequestException('The image must be at most 5 MB.');
    let analysis;
    try {
      analysis = await analyzeIcon(buf);
    } catch (err) {
      throw new BadRequestException((err as Error).message);
    }
    const background = params?.background ?? analysis.background;
    const padding = params?.padding ?? analysis.padding;
    const originalSha = await this.store(buf);
    const renderedSha = await this.store(await renderIcon(buf, background, padding));
    const now = new Date();
    const row: IconRow = {
      id: newId(),
      originalSha,
      renderedSha,
      background,
      padding,
      transparent: analysis.transparent,
      createdAt: now,
      updatedAt: now,
    };
    await this.database.db.insert(this.database.t.icons).values(row);
    return toIconView(row);
  }

  /** Re-renders an icon with new editor settings. Clips using it count as changed. */
  async update(id: string, params: { background: string; padding: number }): Promise<IconView> {
    const row = await this.get(id);
    if (row.background === params.background && row.padding === params.padding) return toIconView(row);
    const original = await this.readFile(row.originalSha);
    const renderedSha = await this.store(await renderIcon(original, params.background, params.padding));
    const now = new Date();
    const { db, t } = this.database;
    await db.update(t.icons).set({ ...params, renderedSha, updatedAt: now }).where(eq(t.icons.id, id));
    await db.update(t.clips).set({ updatedAt: now }).where(eq(t.clips.iconId, id));
    return toIconView({ ...row, ...params, renderedSha, updatedAt: now });
  }

  /** Removes icons no clip uses (after a grace period for in-progress edits) and unreferenced files. */
  async collectGarbage(graceMs = 24 * 3_600_000): Promise<void> {
    const { db, t } = this.database;
    const used = new Set(
      (await db.select({ id: t.clips.iconId }).from(t.clips).where(isNotNull(t.clips.iconId))).map((r) => r.id!),
    );
    const stale = await db
      .select({ id: t.icons.id })
      .from(t.icons)
      .where(lt(t.icons.updatedAt, new Date(Date.now() - graceMs)));
    for (const { id } of stale) if (!used.has(id)) await db.delete(t.icons).where(eq(t.icons.id, id));

    const keep = new Set<string>();
    for (const r of await db.select({ a: t.icons.originalSha, b: t.icons.renderedSha }).from(t.icons)) {
      keep.add(r.a);
      keep.add(r.b);
    }
    let removed = 0;
    for (const file of await readdir(this.config.iconsDir)) {
      const sha = file.replace(/\.png$/, '');
      if (file.endsWith('.png') && SHA.test(sha) && !keep.has(sha)) {
        await rm(this.path(sha), { force: true });
        removed++;
      }
    }
    if (removed) this.logger.log(`Removed ${removed} unused icon file(s)`);
  }
}

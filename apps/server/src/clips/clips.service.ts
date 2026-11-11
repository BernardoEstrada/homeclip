import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { type ClipView, slugify } from '@homeclip/shared';
import { randomUUID } from 'node:crypto';
import { and, asc, eq, ne } from 'drizzle-orm';
import { GrantsService } from '../access/grants.service.js';
import { newId } from '../common/crypto.js';
import { DATABASE, type Database, type Schema } from '../db/database.js';
import { IconsService, toIconView } from '../icons/icons.service.js';

export type ClipRow = Schema['clips']['$inferSelect'];
export type IconRow = Schema['icons']['$inferSelect'];
export interface ClipWithIcon {
  clip: ClipRow;
  icon: IconRow | null;
}

export const toClipView = ({ clip, icon }: ClipWithIcon): ClipView => ({
  id: clip.id,
  name: clip.name,
  slug: clip.slug,
  url: clip.url,
  description: clip.description,
  fullScreen: clip.fullScreen,
  isRemovable: clip.isRemovable,
  icon: icon ? toIconView(icon) : null,
  suggestedApp:
    clip.suggestedAppName && clip.suggestedAppUrl
      ? { name: clip.suggestedAppName, url: clip.suggestedAppUrl, note: clip.suggestedAppNote }
      : null,
  updatedAt: clip.updatedAt.toISOString(),
});

type SuggestedAppInput = { name: string; url: string; note?: string | null } | null | undefined;

/** Maps the API's `suggestedApp` object onto the three columns (undefined = leave unchanged). */
function suggestedColumns(app: SuggestedAppInput): Partial<ClipRow> {
  if (app === undefined) return {};
  return {
    suggestedAppName: app?.name ?? null,
    suggestedAppUrl: app?.url ?? null,
    suggestedAppNote: app?.note || null,
  };
}

interface ClipInput {
  name: string;
  slug?: string;
  url: string;
  description?: string | null;
  fullScreen: boolean;
  isRemovable: boolean;
  iconId?: string | null;
  suggestedApp?: SuggestedAppInput;
}

@Injectable()
export class ClipsService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly icons: IconsService,
    private readonly grants: GrantsService,
  ) {}

  /** All clips with their icons, ordered by name (the order used everywhere, incl. profiles). */
  async all(): Promise<ClipWithIcon[]> {
    const { db, t } = this.database;
    return db
      .select({ clip: t.clips, icon: t.icons })
      .from(t.clips)
      .leftJoin(t.icons, eq(t.icons.id, t.clips.iconId))
      .orderBy(asc(t.clips.name), asc(t.clips.slug));
  }

  async get(id: string): Promise<ClipWithIcon> {
    const { db, t } = this.database;
    const [row] = await db
      .select({ clip: t.clips, icon: t.icons })
      .from(t.clips)
      .leftJoin(t.icons, eq(t.icons.id, t.clips.iconId))
      .where(eq(t.clips.id, id))
      .limit(1);
    if (!row) throw new NotFoundException('Clip not found.');
    return row;
  }

  async create(input: ClipInput): Promise<ClipView> {
    const slug = input.slug ?? (await this.freeSlug(slugify(input.name)));
    await this.assertSlugFree(slug);
    if (input.iconId) await this.icons.get(input.iconId);
    const now = new Date();
    const row: ClipRow = {
      id: newId(),
      name: input.name,
      slug,
      url: input.url,
      description: input.description ?? null,
      fullScreen: input.fullScreen,
      isRemovable: input.isRemovable,
      iconId: input.iconId ?? null,
      payloadUuid: randomUUID().toUpperCase(),
      suggestedAppName: null,
      suggestedAppUrl: null,
      suggestedAppNote: null,
      ...suggestedColumns(input.suggestedApp),
      createdAt: now,
      updatedAt: now,
    };
    await this.database.db.insert(this.database.t.clips).values(row);
    return toClipView(await this.get(row.id));
  }

  async update(id: string, input: Partial<ClipInput>): Promise<ClipView> {
    await this.get(id);
    if (input.slug) await this.assertSlugFree(input.slug, id);
    if (input.iconId) await this.icons.get(input.iconId);
    const patch: Partial<ClipRow> = { updatedAt: new Date(), ...suggestedColumns(input.suggestedApp) };
    for (const k of ['name', 'slug', 'url', 'description', 'fullScreen', 'isRemovable', 'iconId'] as const) {
      if (input[k] !== undefined) (patch as Record<string, unknown>)[k] = input[k];
    }
    const { db, t } = this.database;
    await db.update(t.clips).set(patch).where(eq(t.clips.id, id));
    return toClipView(await this.get(id));
  }

  /** Hard delete (SPEC §3.3): bundle memberships cascade, grants are removed here. */
  async remove(id: string): Promise<void> {
    await this.get(id);
    const { db, t } = this.database;
    await db.transaction(async (tx) => {
      await this.grants.removeTarget('clip', id, tx);
      await tx.delete(t.clips).where(eq(t.clips.id, id));
    });
  }

  private async assertSlugFree(slug: string, exceptId?: string) {
    const { db, t } = this.database;
    const cond = exceptId ? and(eq(t.clips.slug, slug), ne(t.clips.id, exceptId)) : eq(t.clips.slug, slug);
    const [row] = await db.select({ id: t.clips.id }).from(t.clips).where(cond).limit(1);
    if (row) throw new ConflictException(`The slug "${slug}" is taken.`);
  }

  private async freeSlug(base: string): Promise<string> {
    const { db, t } = this.database;
    for (let i = 1; i < 1000; i++) {
      const candidate = i === 1 ? base : `${base.slice(0, 60)}-${i}`;
      const [hit] = await db.select({ id: t.clips.id }).from(t.clips).where(eq(t.clips.slug, candidate)).limit(1);
      if (!hit) return candidate;
    }
    return `${base.slice(0, 50)}-${newId().slice(-6)}`;
  }
}

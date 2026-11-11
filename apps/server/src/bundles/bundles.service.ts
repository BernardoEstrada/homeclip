import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { type BundleView, slugify } from '@homeclip/shared';
import { and, asc, eq, inArray, ne } from 'drizzle-orm';
import { GrantsService } from '../access/grants.service.js';
import { newId } from '../common/crypto.js';
import { DATABASE, type Database } from '../db/database.js';

interface BundleInput {
  name: string;
  slug?: string;
  description?: string | null;
  clipIds: string[];
}

@Injectable()
export class BundlesService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly grants: GrantsService,
  ) {}

  async all(): Promise<BundleView[]> {
    const { db, t } = this.database;
    const [bundles, members] = await Promise.all([
      db.select().from(t.bundles).orderBy(asc(t.bundles.name)),
      db.select().from(t.bundleClips).orderBy(asc(t.bundleClips.position)),
    ]);
    return bundles.map((b) => ({
      id: b.id,
      name: b.name,
      slug: b.slug,
      description: b.description,
      clipIds: members.filter((m) => m.bundleId === b.id).map((m) => m.clipId),
    }));
  }

  async get(id: string): Promise<BundleView> {
    const bundle = (await this.all()).find((b) => b.id === id);
    if (!bundle) throw new NotFoundException('Bundle not found.');
    return bundle;
  }

  async create(input: BundleInput): Promise<BundleView> {
    const slug = input.slug ?? slugify(input.name);
    if (slug === 'all') throw new ConflictException('"all" is reserved.');
    await this.assertSlugFree(slug);
    const id = newId();
    const { db, t } = this.database;
    await db.insert(t.bundles).values({ id, name: input.name, slug, description: input.description ?? null, createdAt: new Date() });
    await this.setClips(id, input.clipIds);
    return this.get(id);
  }

  async update(id: string, input: Partial<BundleInput>): Promise<BundleView> {
    await this.get(id);
    if (input.slug) {
      if (input.slug === 'all') throw new ConflictException('"all" is reserved.');
      await this.assertSlugFree(input.slug, id);
    }
    const patch: Record<string, unknown> = {};
    for (const k of ['name', 'slug', 'description'] as const) if (input[k] !== undefined) patch[k] = input[k];
    const { db, t } = this.database;
    if (Object.keys(patch).length) await db.update(t.bundles).set(patch).where(eq(t.bundles.id, id));
    if (input.clipIds) await this.setClips(id, input.clipIds);
    return this.get(id);
  }

  async remove(id: string): Promise<void> {
    await this.get(id);
    const { db, t } = this.database;
    await db.transaction(async (tx) => {
      await this.grants.removeTarget('bundle', id, tx);
      await tx.delete(t.bundles).where(eq(t.bundles.id, id));
    });
  }

  private async setClips(bundleId: string, clipIds: string[]) {
    const { db, t } = this.database;
    const unique = [...new Set(clipIds)];
    const valid = new Set(
      unique.length ? (await db.select({ id: t.clips.id }).from(t.clips).where(inArray(t.clips.id, unique))).map((r) => r.id) : [],
    );
    const ordered = unique.filter((c) => valid.has(c));
    await db.transaction(async (tx) => {
      await tx.delete(t.bundleClips).where(eq(t.bundleClips.bundleId, bundleId));
      if (ordered.length) await tx.insert(t.bundleClips).values(ordered.map((clipId, position) => ({ bundleId, clipId, position })));
    });
  }

  private async assertSlugFree(slug: string, exceptId?: string) {
    const { db, t } = this.database;
    const cond = exceptId ? and(eq(t.bundles.slug, slug), ne(t.bundles.id, exceptId)) : eq(t.bundles.slug, slug);
    const [row] = await db.select({ id: t.bundles.id }).from(t.bundles).where(cond).limit(1);
    if (row) throw new ConflictException(`The slug "${slug}" is taken.`);
  }
}

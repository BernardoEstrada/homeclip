import { Inject, Injectable } from '@nestjs/common';
import type { GrantView, SubjectGrants, SubjectType, TargetType } from '@homeclip/shared';
import { and, eq, inArray } from 'drizzle-orm';
import { newId } from '../common/crypto.js';
import { DATABASE, type Database, type Tx } from '../db/database.js';

type Db = Database['db'] | Tx;

/** Grants make clips/bundles visible to users/groups (SPEC §5). Polymorphic rows, cleaned up here. */
@Injectable()
export class GrantsService {
  constructor(@Inject(DATABASE) private readonly database: Database) {}

  async all(): Promise<GrantView[]> {
    const { db, t } = this.database;
    return db
      .select({
        id: t.grants.id,
        subjectType: t.grants.subjectType,
        subjectId: t.grants.subjectId,
        targetType: t.grants.targetType,
        targetId: t.grants.targetId,
      })
      .from(t.grants);
  }

  async forSubject(subjectType: SubjectType, subjectId: string): Promise<SubjectGrants> {
    const { db, t } = this.database;
    const rows = await db
      .select({ targetType: t.grants.targetType, targetId: t.grants.targetId })
      .from(t.grants)
      .where(and(eq(t.grants.subjectType, subjectType), eq(t.grants.subjectId, subjectId)));
    return {
      clipIds: rows.filter((r) => r.targetType === 'clip').map((r) => r.targetId),
      bundleIds: rows.filter((r) => r.targetType === 'bundle').map((r) => r.targetId),
    };
  }

  /** Replaces every grant of one subject. Unknown clip/bundle ids are dropped. */
  async setForSubject(subjectType: SubjectType, subjectId: string, input: SubjectGrants): Promise<SubjectGrants> {
    const { db, t } = this.database;
    const clipIds = input.clipIds.length
      ? (await db.select({ id: t.clips.id }).from(t.clips).where(inArray(t.clips.id, input.clipIds))).map((r) => r.id)
      : [];
    const bundleIds = input.bundleIds.length
      ? (await db.select({ id: t.bundles.id }).from(t.bundles).where(inArray(t.bundles.id, input.bundleIds))).map((r) => r.id)
      : [];
    await db.transaction(async (tx) => {
      await this.removeSubject(subjectType, subjectId, tx);
      const now = new Date();
      const rows = [
        ...[...new Set(clipIds)].map((id) => ({ targetType: 'clip' as const, targetId: id })),
        ...[...new Set(bundleIds)].map((id) => ({ targetType: 'bundle' as const, targetId: id })),
      ].map((r) => ({ id: newId(), subjectType, subjectId, ...r, createdAt: now }));
      if (rows.length) await tx.insert(t.grants).values(rows);
    });
    return this.forSubject(subjectType, subjectId);
  }

  /** Subjects that can see a target directly (for the clip/bundle editor). */
  async forTarget(targetType: TargetType, targetId: string): Promise<{ userIds: string[]; groupIds: string[] }> {
    const { db, t } = this.database;
    const rows = await db
      .select({ subjectType: t.grants.subjectType, subjectId: t.grants.subjectId })
      .from(t.grants)
      .where(and(eq(t.grants.targetType, targetType), eq(t.grants.targetId, targetId)));
    return {
      userIds: rows.filter((r) => r.subjectType === 'user').map((r) => r.subjectId),
      groupIds: rows.filter((r) => r.subjectType === 'group').map((r) => r.subjectId),
    };
  }

  /** Replaces who a target is granted to. */
  async setForTarget(targetType: TargetType, targetId: string, input: { userIds: string[]; groupIds: string[] }, tx?: Db) {
    const { t } = this.database;
    const run = async (db: Db) => {
      await this.removeTarget(targetType, targetId, db);
      const now = new Date();
      const rows = [
        ...[...new Set(input.userIds)].map((id) => ({ subjectType: 'user' as const, subjectId: id })),
        ...[...new Set(input.groupIds)].map((id) => ({ subjectType: 'group' as const, subjectId: id })),
      ].map((r) => ({ id: newId(), ...r, targetType, targetId, createdAt: now }));
      if (rows.length) await db.insert(t.grants).values(rows);
    };
    if (tx) await run(tx);
    else await this.database.db.transaction(run);
  }

  async removeSubject(subjectType: SubjectType, subjectId: string, db: Db = this.database.db) {
    const { t } = this.database;
    await db.delete(t.grants).where(and(eq(t.grants.subjectType, subjectType), eq(t.grants.subjectId, subjectId)));
  }

  async removeTarget(targetType: TargetType, targetId: string, db: Db = this.database.db) {
    const { t } = this.database;
    await db.delete(t.grants).where(and(eq(t.grants.targetType, targetType), eq(t.grants.targetId, targetId)));
  }
}

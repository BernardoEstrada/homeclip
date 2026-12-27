import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { GroupView } from '@homeclip/shared';
import { and, asc, eq, inArray, ne, notInArray } from 'drizzle-orm';
import { GrantsService } from '../access/grants.service.js';
import { newId } from '../common/crypto.js';
import { DATABASE, type Database } from '../db/database.js';

@Injectable()
export class GroupsService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly grants: GrantsService,
  ) {}

  async list(): Promise<GroupView[]> {
    const { db, t } = this.database;
    const [groups, members] = await Promise.all([
      db.select().from(t.groups).orderBy(asc(t.groups.name)),
      db.select().from(t.groupMembers),
    ]);
    return groups.map((g) => ({ id: g.id, name: g.name, userIds: members.filter((m) => m.groupId === g.id).map((m) => m.userId) }));
  }

  async get(id: string): Promise<GroupView> {
    const group = (await this.list()).find((g) => g.id === id);
    if (!group) throw new NotFoundException('Group not found.');
    return group;
  }

  async create(input: { name: string; userIds: string[] }): Promise<GroupView> {
    await this.assertNameFree(input.name);
    const { db, t } = this.database;
    const id = newId();
    await db.insert(t.groups).values({ id, name: input.name, createdAt: new Date() });
    await this.setMembers(id, input.userIds);
    return this.get(id);
  }

  async update(id: string, input: { name?: string; userIds?: string[] }): Promise<GroupView> {
    await this.get(id);
    const { db, t } = this.database;
    if (input.name !== undefined) {
      await this.assertNameFree(input.name, id);
      await db.update(t.groups).set({ name: input.name }).where(eq(t.groups.id, id));
    }
    if (input.userIds) await this.setMembers(id, input.userIds);
    return this.get(id);
  }

  async remove(id: string): Promise<void> {
    await this.get(id);
    const { db, t } = this.database;
    await this.grants.removeSubject('group', id);
    await db.delete(t.groups).where(eq(t.groups.id, id));
  }

  private async setMembers(groupId: string, userIds: string[]) {
    const { db, t } = this.database;
    const valid = userIds.length
      ? (await db.select({ id: t.users.id }).from(t.users).where(inArray(t.users.id, userIds))).map((r) => r.id)
      : [];
    await db.transaction(async (tx) => {
      // Only touch what changed, so memberships that came from OIDC stay marked as such.
      await tx.delete(t.groupMembers).where(and(eq(t.groupMembers.groupId, groupId), notInArray(t.groupMembers.userId, valid)));
      if (valid.length) await tx.insert(t.groupMembers).values(valid.map((userId) => ({ groupId, userId }))).onConflictDoNothing();
    });
  }

  private async assertNameFree(name: string, exceptId?: string) {
    const { db, t } = this.database;
    const cond = exceptId ? and(eq(t.groups.name, name), ne(t.groups.id, exceptId)) : eq(t.groups.name, name);
    const [row] = await db.select({ id: t.groups.id }).from(t.groups).where(cond).limit(1);
    if (row) throw new ConflictException('A group with that name exists.');
  }
}

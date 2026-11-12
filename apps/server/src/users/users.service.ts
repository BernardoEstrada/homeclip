import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import type { AdminUser, Me, TempPasswordResult } from '@homeclip/shared';
import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray, ne, or, sql } from 'drizzle-orm';
import { GrantsService } from '../access/grants.service.js';
import { AuthService } from '../auth/auth.service.js';
import { newId, randomPassword } from '../common/crypto.js';
import { iso, type UserRow } from '../common/http.js';
import { type AppConfig, CONFIG } from '../config/config.js';
import { DATABASE, type Database } from '../db/database.js';

export const toMe = (u: UserRow): Me => ({
  id: u.id,
  username: u.username,
  displayName: u.displayName,
  email: u.email,
  emailVerified: u.emailVerified,
  isAdmin: u.isAdmin,
  mustChangePassword: u.mustChangePassword,
});

@Injectable()
export class UsersService implements OnApplicationBootstrap {
  private readonly logger = new Logger(UsersService.name);

  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(CONFIG) private readonly config: AppConfig,
    private readonly auth: AuthService,
    private readonly grants: GrantsService,
  ) {}

  /** Creates the bootstrap admin from ADMIN_USERNAME / ADMIN_PASSWORD when there are no users. */
  async onApplicationBootstrap() {
    const admin = this.config.bootstrapAdmin;
    if (!admin || (await this.count()) > 0) return;
    await this.insert({
      username: admin.username.toLowerCase(),
      email: admin.email,
      displayName: admin.username,
      isAdmin: true,
      password: admin.password,
      mustChangePassword: false,
    });
    this.logger.log(`Created admin "${admin.username}" from ADMIN_USERNAME`);
  }

  async count(): Promise<number> {
    const { db, t } = this.database;
    const [row] = await db.select({ n: sql<number>`count(*)` }).from(t.users);
    return Number(row?.n ?? 0);
  }

  async byId(id: string): Promise<UserRow> {
    const { db, t } = this.database;
    const [user] = await db.select().from(t.users).where(eq(t.users.id, id)).limit(1);
    if (!user) throw new NotFoundException('User not found.');
    return user;
  }

  async groupIdsOf(userId: string): Promise<string[]> {
    const { db, t } = this.database;
    const rows = await db.select({ id: t.groupMembers.groupId }).from(t.groupMembers).where(eq(t.groupMembers.userId, userId));
    return rows.map((r) => r.id);
  }

  async insert(input: {
    username: string;
    email?: string | null;
    displayName?: string;
    isAdmin: boolean;
    password?: string | null;
    mustChangePassword: boolean;
    groupIds?: string[];
  }): Promise<UserRow> {
    const { db, t } = this.database;
    const email = input.email?.toLowerCase() ?? null;
    const [clash] = await db
      .select({ username: t.users.username })
      .from(t.users)
      .where(email ? or(eq(t.users.username, input.username), eq(t.users.email, email)) : eq(t.users.username, input.username))
      .limit(1);
    if (clash) throw new ConflictException(clash.username === input.username ? 'That username is taken.' : 'That email is already in use.');
    const user: UserRow = {
      id: newId(),
      username: input.username,
      email,
      // Emails set by an admin (or the bootstrap env) are trusted for SSO matching.
      emailVerified: !!email,
      displayName: input.displayName?.trim() || input.username,
      passwordHash: input.password ? await this.auth.hashPassword(input.password) : null,
      isAdmin: input.isAdmin,
      mustChangePassword: input.mustChangePassword,
      profileUuid: randomUUID().toUpperCase(),
      createdAt: new Date(),
      lastLoginAt: null,
    };
    await db.insert(t.users).values(user);
    if (input.groupIds?.length) await this.setGroups(user.id, input.groupIds);
    return user;
  }

  async list(): Promise<AdminUser[]> {
    const { db, t } = this.database;
    const [rows, members, selections] = await Promise.all([
      db.select().from(t.users).orderBy(asc(t.users.username)),
      db.select().from(t.groupMembers),
      db.select({ userId: t.selections.userId, at: t.selections.lastInstallAt }).from(t.selections),
    ]);
    const installs = new Map(selections.map((s) => [s.userId, s.at]));
    return rows.map((u) => ({
      ...toMe(u),
      groupIds: members.filter((m) => m.userId === u.id).map((m) => m.groupId),
      hasPassword: !!u.passwordHash,
      createdAt: u.createdAt.toISOString(),
      lastLoginAt: iso(u.lastLoginAt),
      lastInstallAt: iso(installs.get(u.id)),
    }));
  }

  async adminView(id: string): Promise<AdminUser> {
    const user = (await this.list()).find((u) => u.id === id);
    if (!user) throw new NotFoundException('User not found.');
    return user;
  }

  /** Admin-created accounts get a random temporary password the user must change on first sign-in. */
  async createWithTempPassword(input: {
    username: string;
    email?: string;
    displayName?: string;
    isAdmin: boolean;
    groupIds: string[];
  }): Promise<TempPasswordResult> {
    const temporaryPassword = randomPassword();
    const user = await this.insert({ ...input, password: temporaryPassword, mustChangePassword: true });
    return { user: await this.adminView(user.id), temporaryPassword };
  }

  async resetPassword(id: string): Promise<TempPasswordResult> {
    await this.byId(id);
    const temporaryPassword = randomPassword();
    const { db, t } = this.database;
    await db
      .update(t.users)
      .set({ passwordHash: await this.auth.hashPassword(temporaryPassword), mustChangePassword: true })
      .where(eq(t.users.id, id));
    await this.auth.revokeAllSessions(id);
    return { user: await this.adminView(id), temporaryPassword };
  }

  async update(
    actorId: string,
    id: string,
    input: { displayName?: string; email?: string | null; isAdmin?: boolean; groupIds?: string[] },
  ): Promise<AdminUser> {
    const user = await this.byId(id);
    if (input.isAdmin === false && user.isAdmin) {
      if (id === actorId) throw new BadRequestException("You can't remove your own admin rights.");
      await this.assertAnotherAdmin(id);
    }
    const patch: Partial<UserRow> = {};
    if (input.displayName !== undefined) patch.displayName = input.displayName || user.username;
    if (input.isAdmin !== undefined) patch.isAdmin = input.isAdmin;
    if (input.email !== undefined) {
      patch.email = input.email?.toLowerCase() ?? null;
      patch.emailVerified = !!patch.email;
      await this.assertEmailFree(patch.email, id);
    }
    const { db, t } = this.database;
    if (Object.keys(patch).length) await db.update(t.users).set(patch).where(eq(t.users.id, id));
    if (input.groupIds) await this.setGroups(id, input.groupIds);
    return this.adminView(id);
  }

  async remove(actorId: string, id: string): Promise<void> {
    if (id === actorId) throw new BadRequestException("You can't delete yourself.");
    const user = await this.byId(id);
    if (user.isAdmin) await this.assertAnotherAdmin(id);
    const { db, t } = this.database;
    await this.grants.removeSubject('user', id);
    await db.delete(t.users).where(eq(t.users.id, id));
  }

  private async setGroups(userId: string, groupIds: string[]) {
    const { db, t } = this.database;
    const valid = groupIds.length
      ? (await db.select({ id: t.groups.id }).from(t.groups).where(inArray(t.groups.id, groupIds))).map((r) => r.id)
      : [];
    await db.transaction(async (tx) => {
      await tx.delete(t.groupMembers).where(eq(t.groupMembers.userId, userId));
      if (valid.length) await tx.insert(t.groupMembers).values([...new Set(valid)].map((groupId) => ({ groupId, userId })));
    });
  }

  private async assertAnotherAdmin(exceptId: string) {
    const { db, t } = this.database;
    const [row] = await db
      .select({ n: sql<number>`count(*)` })
      .from(t.users)
      .where(and(eq(t.users.isAdmin, true), ne(t.users.id, exceptId)));
    if (Number(row?.n ?? 0) === 0) throw new BadRequestException('There must be at least one admin.');
  }

  private async assertEmailFree(email: string | null, exceptId: string) {
    if (!email) return;
    const { db, t } = this.database;
    const [row] = await db.select({ id: t.users.id }).from(t.users).where(and(eq(t.users.email, email), ne(t.users.id, exceptId))).limit(1);
    if (row) throw new ConflictException('That email is already in use.');
  }

  /** Self-service: display name and email. A self-entered email is unverified, so SSO ignores it. */
  async updateProfile(user: UserRow, input: { displayName?: string; email?: string | null }): Promise<Me> {
    const patch: Partial<UserRow> = {};
    if (input.displayName !== undefined) patch.displayName = input.displayName || user.username;
    if (input.email !== undefined) {
      const email = input.email?.toLowerCase() ?? null;
      if (email !== user.email) {
        await this.assertEmailFree(email, user.id);
        patch.email = email;
        patch.emailVerified = false;
      }
    }
    if (Object.keys(patch).length) {
      const { db, t } = this.database;
      await db.update(t.users).set(patch).where(eq(t.users.id, user.id));
    }
    return toMe({ ...user, ...patch });
  }

  async changePassword(user: UserRow, current: string | undefined, next: string, sessionId?: string): Promise<void> {
    if (user.passwordHash && !(await this.auth.verifyPassword(user.passwordHash, current ?? ''))) {
      throw new BadRequestException('Your current password is wrong.');
    }
    if (current && current === next) throw new BadRequestException('Choose a new password, not the current one.');
    const { db, t } = this.database;
    await db
      .update(t.users)
      .set({ passwordHash: await this.auth.hashPassword(next), mustChangePassword: false })
      .where(eq(t.users.id, user.id));
    await this.auth.revokeAllSessions(user.id, sessionId);
  }

  /** Finds the user for an OIDC identity: by linked subject, else by verified email (then links it). */
  async findForOidc(claims: { issuer: string; subject: string; email: string | null }): Promise<UserRow | null> {
    const { db, t } = this.database;
    const [link] = await db
      .select({ user: t.users })
      .from(t.oidcIdentities)
      .innerJoin(t.users, eq(t.users.id, t.oidcIdentities.userId))
      .where(and(eq(t.oidcIdentities.issuer, claims.issuer), eq(t.oidcIdentities.subject, claims.subject)))
      .limit(1);
    if (link) return link.user;
    if (!claims.email) return null;
    const [user] = await db
      .select()
      .from(t.users)
      .where(and(eq(t.users.email, claims.email), eq(t.users.emailVerified, true)))
      .limit(1);
    if (!user) return null;
    await db
      .insert(t.oidcIdentities)
      .values({ id: newId(), userId: user.id, issuer: claims.issuer, subject: claims.subject, createdAt: new Date() })
      .onConflictDoNothing();
    return user;
  }
}

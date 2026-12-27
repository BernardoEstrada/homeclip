import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { hash, verify } from '@node-rs/argon2';
import { and, eq, gt, lt, ne, or, sql } from 'drizzle-orm';
import type { Request, Response } from 'express';
import { randomToken, sha256Hex } from '../common/crypto.js';
import type { AuthContext, UserRow } from '../common/http.js';
import { type AppConfig, CONFIG } from '../config/config.js';
import { DATABASE, type Database } from '../db/database.js';

export const SESSION_COOKIE = 'homeclip_session';
const SEEN_UPDATE_INTERVAL_MS = 5 * 60_000;

@Injectable()
export class AuthService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(CONFIG) private readonly config: AppConfig,
  ) {}

  hashPassword(password: string): Promise<string> {
    return hash(password);
  }

  async verifyPassword(passwordHash: string | null, password: string): Promise<boolean> {
    if (!passwordHash) return false;
    try {
      return await verify(passwordHash, password);
    } catch {
      return false;
    }
  }

  /** Finds a user by username or email and checks the password. */
  async checkCredentials(login: string, password: string): Promise<UserRow> {
    const { db, t } = this.database;
    const key = login.trim().toLowerCase();
    const [user] = await db
      .select()
      .from(t.users)
      .where(or(eq(t.users.username, key), eq(sql`lower(${t.users.email})`, key)))
      .limit(1);
    // Always verify a hash so response time doesn't reveal whether the user exists.
    const ok = await this.verifyPassword(user?.passwordHash ?? DUMMY_HASH, password);
    if (!user || !ok) throw new UnauthorizedException('Wrong username or password.');
    return user;
  }

  async startSession(user: UserRow, req: Request, res: Response, viaOidc = false): Promise<void> {
    const { db, t } = this.database;
    const token = randomToken();
    const now = new Date();
    await db.insert(t.sessions).values({
      id: sha256Hex(token),
      userId: user.id,
      createdAt: now,
      lastSeenAt: now,
      expiresAt: new Date(now.getTime() + this.config.sessionTtlMs),
      userAgent: req.get('user-agent')?.slice(0, 300) ?? null,
      ip: req.ip ?? null,
      viaOidc,
    });
    await db.update(t.users).set({ lastLoginAt: now }).where(eq(t.users.id, user.id));
    res.cookie(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.config.cookieSecure,
      path: '/',
      maxAge: this.config.sessionTtlMs,
    });
  }

  async endSession(req: Request, res: Response): Promise<void> {
    const sessionId = req.identity?.sessionId;
    if (sessionId) {
      const { db, t } = this.database;
      await db.delete(t.sessions).where(eq(t.sessions.id, sessionId));
    }
    res.clearCookie(SESSION_COOKIE, { path: '/' });
  }

  async revokeAllSessions(userId: string, exceptSessionId?: string): Promise<void> {
    const { db, t } = this.database;
    const cond = exceptSessionId
      ? and(eq(t.sessions.userId, userId), ne(t.sessions.id, exceptSessionId))
      : eq(t.sessions.userId, userId);
    await db.delete(t.sessions).where(cond);
  }

  /** Resolves the caller from the session cookie (sliding expiry). */
  async resolve(req: Request): Promise<AuthContext | null> {
    const token = req.cookies?.[SESSION_COOKIE] as string | undefined;
    if (!token) return null;
    const { db, t } = this.database;
    const id = sha256Hex(token);
    const now = new Date();
    const [row] = await db
      .select({ session: t.sessions, user: t.users })
      .from(t.sessions)
      .innerJoin(t.users, eq(t.users.id, t.sessions.userId))
      .where(and(eq(t.sessions.id, id), gt(t.sessions.expiresAt, now)))
      .limit(1);
    if (!row) return null;
    if (now.getTime() - row.session.lastSeenAt.getTime() > SEEN_UPDATE_INTERVAL_MS) {
      await db
        .update(t.sessions)
        .set({ lastSeenAt: now, expiresAt: new Date(now.getTime() + this.config.sessionTtlMs) })
        .where(eq(t.sessions.id, id));
    }
    // The provider vouched for this session, so a temporary password nobody told the user about
    // must not lock them out. It still has to be changed when it's used to sign in.
    const mustChangePassword = row.user.mustChangePassword && !row.session.viaOidc;
    return { user: { ...row.user, mustChangePassword }, sessionId: id };
  }

  async purgeExpired(): Promise<void> {
    const { db, t } = this.database;
    await db.delete(t.sessions).where(lt(t.sessions.expiresAt, new Date()));
  }
}

// argon2id hash of a random string; used to equalize timing for unknown users.
const DUMMY_HASH =
  '$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHRzb21lc2FsdA$J7cYB4K0RZQ3Ue4GmF5yqf2m1Yq4Wp7mXq7pW0mFz6E';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Request, Response } from 'express';
import { toIdentity } from '../auth/oidc.service.js';
import { SESSION_COOKIE } from '../auth/auth.service.js';
import { setup } from '../test/helpers.js';
import type { OidcIdentity } from './users.service.js';

const identity = (subject: string, extra: Partial<OidcIdentity> = {}): OidcIdentity => ({
  issuer: 'https://idp',
  subject,
  email: `${subject}@example.com`,
  emailVerified: true,
  username: subject,
  displayName: null,
  groups: null,
  ...extra,
});

describe('OIDC accounts', () => {
  let s: Awaited<ReturnType<typeof setup>>;
  beforeAll(async () => {
    s = await setup();
  });
  afterAll(() => s.close());

  it('creates an account for a stranger: no password, not an admin, reused next time', async () => {
    const user = await s.users.signInWithOidc(identity('nia', { displayName: 'Nia R' }));
    expect(user).toMatchObject({ username: 'nia', displayName: 'Nia R', email: 'nia@example.com', emailVerified: true });
    expect(user).toMatchObject({ passwordHash: null, isAdmin: false, mustChangePassword: false });
    expect((await s.users.signInWithOidc(identity('nia', { email: null }))).id).toBe(user.id);
  });

  it('links an existing account by verified email, then by subject', async () => {
    const mom = await s.users.insert({ username: 'mom', email: 'mom@example.com', isAdmin: false, mustChangePassword: false });
    expect((await s.users.signInWithOidc(identity('sub-mom', { email: 'mom@example.com' }))).id).toBe(mom.id);
    expect((await s.users.signInWithOidc(identity('sub-mom', { email: null }))).id).toBe(mom.id);
  });

  it("never hands over an existing account when either side's email is unverified", async () => {
    const boss = await s.users.insert({ username: 'boss', email: 'boss@example.com', isAdmin: true, mustChangePassword: false });
    const fake = await s.users.signInWithOidc(identity('x1', { username: 'boss', email: 'boss@example.com', emailVerified: false }));
    expect(fake.id).not.toBe(boss.id);
    expect(fake).toMatchObject({ username: 'boss-2', email: null, isAdmin: false });

    const kid = await s.user('kid');
    await s.users.updateProfile(kid, { email: 'dad@example.com' });
    const dad = await s.users.signInWithOidc(identity('dad'));
    expect(dad.id).not.toBe(kid.id);
    expect(dad.email).toBeNull();
  });

  it('keeps an unverified email as unverified', async () => {
    expect(await s.users.signInWithOidc(identity('uma', { emailVerified: false }))).toMatchObject({ email: 'uma@example.com', emailVerified: false });
  });

  it('makes valid, unique usernames', async () => {
    const name = async (subject: string, username: string | null, email: string | null = null) =>
      (await s.users.signInWithOidc(identity(subject, { username, email }))).username;
    expect(await name('u1', 'Ana López')).toBe('ana-lopez');
    expect(await name('u2', 'ana.lopez@example.com')).toBe('ana.lopez');
    expect(await name('u3', null, 'zed@example.com')).toBe('zed');
    expect(await name('u4', '家族')).toBe('user');
    expect(await name('u5', 'a'.repeat(50))).toBe('a'.repeat(32));
    expect(await name('u6', 'a'.repeat(50))).toBe(`${'a'.repeat(30)}-2`);
  });

  it('syncs matching groups, leaves admin-made memberships alone', async () => {
    const media = await s.groups.create({ name: 'Media Users', userIds: [] });
    const storage = await s.groups.create({ name: 'storage', userIds: [] });
    const odd = await s.groups.create({ name: '家族', userIds: [] });
    const signIn = (groups: string[] | null) => s.users.signInWithOidc(identity('gus', { groups }));

    const gus = await signIn(['media-users', 'auth_admins', 'clip', '!!!']);
    expect(gus.isAdmin).toBe(false);
    expect(await s.users.groupIdsOf(gus.id)).toEqual([media.id]);

    // Saving forms that include the OIDC membership must not turn it into a manual one.
    await s.users.update('admin', gus.id, { groupIds: [media.id, storage.id] });
    await s.groups.update(media.id, { userIds: [gus.id] });

    await signIn(null); // no claim: leave everything
    expect((await s.users.groupIdsOf(gus.id)).sort()).toEqual([media.id, storage.id].sort());
    await signIn([]);
    expect(await s.users.groupIdsOf(gus.id)).toEqual([storage.id]);
    await signIn(['storage']);
    await signIn([]);
    expect(await s.users.groupIdsOf(gus.id)).toEqual([storage.id]);

    await s.users.update('admin', gus.id, { groupIds: [] });
    expect(await s.users.groupIdsOf(gus.id)).toEqual([]);
    expect((await s.groups.get(odd.id)).userIds).toEqual([]);
  });

  it('a pending temporary password blocks password sessions, not SSO ones', async () => {
    const { user } = await s.users.createWithTempPassword({ username: 'tmp', email: 'tmp@example.com', isAdmin: false, groupIds: [] });
    const session = async (viaOidc: boolean) => {
      const row = await s.users.signInWithOidc(identity('tmp'));
      expect(row.id).toBe(user.id);
      let token = '';
      const res = { cookie: (_: string, value: string) => (token = value) } as unknown as Response;
      await s.auth.startSession(row, { get: () => undefined } as unknown as Request, res, viaOidc);
      return s.auth.resolve({ cookies: { [SESSION_COOKIE]: token } } as unknown as Request);
    };
    expect((await session(true))?.user.mustChangePassword).toBe(false);
    expect((await session(false))?.user.mustChangePassword).toBe(true);
  });
});

describe('toIdentity', () => {
  it('reads claims defensively', () => {
    expect(toIdentity('i', 's', { email: 'A@B.co', email_verified: 'true', groups: ['a', 1], name: ' ' })).toEqual({
      issuer: 'i', subject: 's', email: 'a@b.co', emailVerified: true, username: null, displayName: null, groups: ['a'],
    });
    expect(toIdentity('i', 's', { email: null, groups: 'solo' })).toMatchObject({ email: null, emailVerified: false, groups: ['solo'] });
    expect(toIdentity('i', 's', {}).groups).toBeNull();
  });
});

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setup, testPng } from '../test/helpers.js';

describe('ProfilesService (visibility, selection, install)', () => {
  let s: Awaited<ReturnType<typeof setup>>;
  let ids: Record<string, string>;
  let users: Record<string, Awaited<ReturnType<Awaited<ReturnType<typeof setup>>['user']>>>;

  beforeAll(async () => {
    s = await setup();
    const icon = await s.icons.upload(await testPng());
    const [jelly, seerr, admin, nas, photos] = await Promise.all([
      s.clip('Jellyfin', { iconId: icon.id }),
      s.clip('Seerr'),
      s.clip('Admin'),
      s.clip('NAS'),
      s.clip('Photos'),
    ]);
    const media = await s.bundles.create({ name: 'Media', clipIds: [jelly.id, seerr.id, admin.id] });
    const storage = await s.bundles.create({ name: 'Storage', clipIds: [nas.id, photos.id] });
    users = { root: await s.user('root', true), ana: await s.user('ana'), bob: await s.user('bob') };
    const family = await s.groups.create({ name: 'family', userIds: [users.ana!.id, users.bob!.id] });
    // family sees storage; ana also sees jelly + seerr directly. Nobody but admins sees "Admin".
    await s.grants.setForSubject('group', family.id, { clipIds: [], bundleIds: [storage.id] });
    await s.grants.setForSubject('user', users.ana!.id, { clipIds: [jelly.id, seerr.id], bundleIds: [] });
    ids = { jelly: jelly.id, seerr: seerr.id, admin: admin.id, nas: nas.id, photos: photos.id, media: media.id, storage: storage.id, icon: icon.id };
  });
  afterAll(() => s.close());

  it('partially visible bundles show only the visible clips; invisible clips are never listed', async () => {
    const c = await s.profiles.catalog(users.ana!);
    expect(c.bundles.map((b) => b.slug)).toEqual(['all', 'media', 'storage']);
    expect(c.bundles.find((b) => b.slug === 'media')!.clipIds).toEqual([ids.jelly, ids.seerr]);
    expect(c.clips.map((x) => x.name)).toEqual(['Jellyfin', 'NAS', 'Photos', 'Seerr']);
    expect(JSON.stringify(c)).not.toContain(ids.admin);
  });

  it('bundles with nothing visible are hidden', async () => {
    const c = await s.profiles.catalog(users.bob!);
    expect(c.bundles.map((b) => b.slug)).toEqual(['all', 'storage']);
  });

  it('admins see everything', async () => {
    const c = await s.profiles.catalog(users.root!);
    expect(c.clips).toHaveLength(5);
  });

  it('defaults to "all" and honours bundle picks and opt-outs', async () => {
    expect((await s.profiles.catalog(users.ana!)).selectedClipIds).toHaveLength(4);
    const c = await s.profiles.saveSelection(users.ana!, { bundles: ['media', 'storage'], optOut: [ids.photos!, ids.admin!] });
    expect(c.selectedClipIds).toEqual([ids.jelly, ids.nas, ids.seerr]);
  });

  it('install builds a profile with only the selected clips and a working download link', async () => {
    const ticket = await s.profiles.install(users.ana!);
    expect(ticket.clipCount).toBe(3);
    const token = ticket.url.split('/')[3]!;
    const { xml, filename } = await s.profiles.download(token);
    expect(filename).toBe('homeclip-ana.mobileconfig');
    expect(xml.match(/com\.apple\.webClip\.managed/g)).toHaveLength(3);
    expect(xml).toContain('https://jellyfin.example.com');
    expect(xml).not.toContain('https://photos.example.com');
    expect(xml).not.toContain('https://admin.example.com');
    await expect(s.profiles.download('forged.token')).rejects.toThrow('expired');
  });

  it('flags changes since the last install (clip edits, icon edits, selection changes)', async () => {
    expect((await s.profiles.catalog(users.ana!)).changedSinceInstall).toBe(false);
    await s.icons.update(ids.icon!, { background: '#000000', padding: 0.2 });
    expect((await s.profiles.catalog(users.ana!)).changedSinceInstall).toBe(true);
    await s.profiles.install(users.ana!);
    expect((await s.profiles.catalog(users.ana!)).changedSinceInstall).toBe(false);
    await s.clips.update(ids.nas!, { url: 'https://nas2.example.com' });
    expect((await s.profiles.catalog(users.ana!)).changedSinceInstall).toBe(true);
    await s.profiles.install(users.ana!);
    await s.profiles.saveSelection(users.ana!, { bundles: ['all'], optOut: [] });
    expect((await s.profiles.catalog(users.ana!)).changedSinceInstall).toBe(true);
  });

  it('a suggested app replaces the web clip unless the user opts in, and flags an update', async () => {
    await s.profiles.saveSelection(users.ana!, { bundles: ['media'], optOut: [] });
    await s.profiles.install(users.ana!);
    await s.clips.update(ids.jelly!, {
      suggestedApp: { name: 'Streamyfin', url: 'https://apps.apple.com/app/id6593660679', note: 'Plays Jellyfin better' },
    });
    let c = await s.profiles.catalog(users.ana!);
    expect(c.changedSinceInstall).toBe(true);
    expect(c.selectedClipIds).toEqual([ids.seerr]);
    expect(c.suggestedAppClipIds).toEqual([ids.jelly]);
    expect(c.clips.find((x) => x.id === ids.jelly)!.suggestedApp).toEqual({
      name: 'Streamyfin',
      url: 'https://apps.apple.com/app/id6593660679',
      note: 'Plays Jellyfin better',
    });
    const ticket = await s.profiles.install(users.ana!);
    expect(ticket.suggestedAppClipIds).toEqual([ids.jelly]);
    expect((await s.profiles.download(ticket.url.split('/')[3]!)).xml).not.toContain('jellyfin.example.com');

    c = await s.profiles.saveSelection(users.ana!, { bundles: ['media'], optOut: [], optIn: [ids.jelly!] });
    expect(c.selectedClipIds).toEqual([ids.jelly, ids.seerr]);
    expect(c.suggestedAppClipIds).toEqual([]);
    expect(c.selection.optIn).toEqual([ids.jelly]);

    await s.clips.update(ids.jelly!, { suggestedApp: null });
    expect((await s.profiles.catalog(users.ana!)).clips.find((x) => x.id === ids.jelly)!.suggestedApp).toBeNull();
  });

  it('install refuses an empty selection', async () => {
    await s.profiles.saveSelection(users.bob!, { bundles: [], optOut: [] });
    await expect(s.profiles.install(users.bob!)).rejects.toThrow('at least one');
  });

  it('deleting a clip removes it from bundles and grants; deleting a group removes its grants', async () => {
    await s.clips.remove(ids.seerr!);
    expect((await s.bundles.get(ids.media!)).clipIds).toEqual([ids.jelly, ids.admin]);
    expect((await s.grants.forSubject('user', users.ana!.id)).clipIds).toEqual([ids.jelly]);
    const [family] = await s.groups.list();
    await s.groups.remove(family!.id);
    expect((await s.profiles.catalog(users.bob!)).clips).toHaveLength(0);
  });
});

describe('UsersService', () => {
  let s: Awaited<ReturnType<typeof setup>>;
  beforeAll(async () => {
    s = await setup();
  });
  afterAll(() => s.close());

  it('keeps at least one admin', async () => {
    const root = await s.user('root', true);
    const other = await s.user('other', true);
    await s.users.update(root.id, other.id, { isAdmin: false });
    await expect(s.users.update(other.id, root.id, { isAdmin: false })).rejects.toThrow('at least one admin');
    await expect(s.users.remove(root.id, root.id)).rejects.toThrow('yourself');
  });

  it('creates users with a temporary password and gives each a profile UUID', async () => {
    const { user, temporaryPassword } = await s.users.createWithTempPassword({ username: 'kid', isAdmin: false, groupIds: [] });
    expect(user.mustChangePassword).toBe(true);
    const row = await s.auth.checkCredentials('kid', temporaryPassword);
    expect(row.profileUuid).toMatch(/^[0-9A-F-]{36}$/);
  });

  it('self-entered emails are unverified and never used for SSO matching', async () => {
    const kid = await s.user('kid2');
    const me = await s.users.updateProfile(kid, { displayName: 'Kiddo', email: 'boss@example.com' });
    expect(me).toMatchObject({ displayName: 'Kiddo', email: 'boss@example.com', emailVerified: false });
    expect(await s.users.findForOidc({ issuer: 'https://idp', subject: 'boss', email: 'boss@example.com' })).toBeNull();
    const root = await s.user('root2', true);
    await s.users.update(root.id, kid.id, { email: 'boss@example.com' });
    expect((await s.users.findForOidc({ issuer: 'https://idp', subject: 'boss', email: 'boss@example.com' }))?.id).toBe(kid.id);
  });

  it('OIDC only matches existing users by email, then by linked subject', async () => {
    await s.users.insert({ username: 'mom', email: 'mom@example.com', isAdmin: false, mustChangePassword: false });
    expect(await s.users.findForOidc({ issuer: 'https://idp', subject: 'x', email: 'stranger@example.com' })).toBeNull();
    const linked = await s.users.findForOidc({ issuer: 'https://idp', subject: 'sub-mom', email: 'mom@example.com' });
    expect(linked?.username).toBe('mom');
    expect((await s.users.findForOidc({ issuer: 'https://idp', subject: 'sub-mom', email: null }))?.username).toBe('mom');
  });
});

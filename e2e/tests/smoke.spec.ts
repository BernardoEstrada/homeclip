import { type APIRequestContext, expect, test } from '@playwright/test';
import { deflateSync } from 'node:zlib';

const ADMIN = { login: 'admin', password: 'correct-horse-1' };
const IDP = `http://localhost:${process.env.E2E_IDP_PORT ?? 3498}`;
const csrf = { 'x-homeclip-request': '1' };

test.describe.configure({ mode: 'serial' });

/** A tiny solid-colour PNG, built by hand so the test needs no image library. */
function png(size: number, rgb: [number, number, number]): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf: Buffer) => {
    let c = 0xffffffff;
    for (const b of buf) c = crcTable[(c ^ b) & 0xff]! ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: size }, () => rgb).flat())]);
  const raw = Buffer.concat(Array.from({ length: size }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

async function login(request: APIRequestContext, creds = ADMIN) {
  const res = await request.post('/api/auth/login', { data: creds, headers: csrf });
  expect(res.ok()).toBeTruthy();
}

let tempPassword = '';

test('admin signs in and creates a clip with an edited icon', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/login/);
  await page.getByLabel('Username or email').fill(ADMIN.login);
  await page.getByLabel('Password').fill(ADMIN.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('Nothing here yet')).toBeVisible();

  await page.getByRole('link', { name: 'Admin' }).click();
  await expect(page).toHaveURL(/\/admin\/clips/);
  await page.getByRole('button', { name: 'New clip' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Jellyfin');
  await page.getByLabel('URL').fill('https://jellyfin.example.com');
  await page.locator('input[type=file]').setInputFiles({ name: 'jelly.png', mimeType: 'image/png', buffer: png(96, [120, 40, 200]) });
  await expect(page.getByText('Padding · 0%')).toBeVisible();
  await page.getByLabel(/Padding/).fill('0.2');
  await expect(page.getByText('Padding · 20%')).toBeVisible();
  await expect(page.getByRole('img', { name: 'Icon preview' })).toBeVisible();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('button', { name: /Jellyfin/ })).toBeVisible();
});

test('admin sets up a bundle, a group and a user through the API', async ({ request }) => {
  await login(request);
  const clips = await (await request.get('/api/admin/clips')).json();
  expect(clips[0].icon.padding).toBe(0.2);
  const seerr = await (await request.post('/api/admin/clips', { headers: csrf, data: { name: 'Seerr', url: 'https://seerr.example.com' } })).json();
  const secret = await (await request.post('/api/admin/clips', { headers: csrf, data: { name: 'Secret', url: 'https://secret.example.com' } })).json();
  const bundle = await (
    await request.post('/api/admin/bundles', { headers: csrf, data: { name: 'Media', clipIds: [clips[0].id, seerr.id, secret.id] } })
  ).json();
  const created = await (await request.post('/api/admin/users', { headers: csrf, data: { username: 'ana', displayName: 'Ana' } })).json();
  tempPassword = created.temporaryPassword;
  const group = await (await request.post('/api/admin/groups', { headers: csrf, data: { name: 'family', userIds: [created.user.id] } })).json();
  const grants = await request.put(`/api/admin/groups/${group.id}/grants`, {
    headers: csrf,
    data: { bundleIds: [], clipIds: [clips[0].id, seerr.id] },
  });
  expect(grants.ok()).toBeTruthy();
  expect(bundle.clipIds).toHaveLength(3);
});

test('a family member picks clips and downloads a profile', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Username or email').fill('ana');
  await page.getByLabel('Password').fill(tempPassword);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Choose your password' })).toBeVisible();
  await page.getByLabel('Temporary password').fill(tempPassword);
  await page.getByLabel('New password', { exact: true }).fill('ana-password-1');
  await page.getByLabel('Repeat new password').fill('ana-password-1');
  await page.getByRole('button', { name: 'Save password' }).click();

  await expect(page.getByRole('heading', { name: /Hi Ana/ })).toBeVisible();
  // The bundle shows only what Ana can see: 2 of its 3 clips; "Secret" never appears.
  await expect(page.getByRole('button', { name: /Media/ })).toContainText('2');
  await expect(page.getByText('Secret')).toHaveCount(0);
  await expect(page.getByText('2 clips selected')).toBeVisible();

  await page.getByLabel('Include Seerr').uncheck();
  await expect(page.getByText('1 clip selected')).toBeVisible();

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Install' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('homeclip-ana.mobileconfig');
  const xml = await (await file.createReadStream()).toArray().then((c) => Buffer.concat(c).toString('utf8'));
  expect(xml).toContain('<string>https://jellyfin.example.com</string>');
  expect(xml).not.toContain('seerr.example.com');
  expect(xml).toContain('<key>Icon</key>');
  expect(xml).toContain('<string>dev.berest.homeclip.ana</string>');
  await expect(page.getByRole('heading', { name: 'Finish in Settings' })).toBeVisible();
});

test('permissions: anonymous and non-admin callers are refused', async ({ playwright, baseURL }) => {
  const anon = await playwright.request.newContext({ baseURL });
  expect((await anon.get('/api/me/catalog')).status()).toBe(401);
  expect((await anon.get('/api/profiles/forged/x.mobileconfig')).status()).toBe(404);
  await login(anon, { login: 'ana', password: 'ana-password-1' });
  expect((await anon.get('/api/admin/clips')).status()).toBe(403);
  expect((await anon.post('/api/me/install')).status()).toBe(403); // missing CSRF header
  const catalog = await (await anon.get('/api/me/catalog')).json();
  expect(catalog.clips.map((c: { name: string }) => c.name)).toEqual(['Jellyfin', 'Seerr']);
});

test('phone layout: install bar is reachable', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page.request, { login: 'ana', password: 'ana-password-1' });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Install' })).toBeInViewport();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(overflow).toBe(false);
});

test('a suggested native app replaces the web clip by default', async ({ page, request }) => {
  await login(request);
  const clips = await (await request.get('/api/admin/clips')).json();
  const jelly = clips.find((c: { name: string }) => c.name === 'Jellyfin');
  const res = await request.patch(`/api/admin/clips/${jelly.id}`, {
    headers: csrf,
    data: { suggestedApp: { name: 'Streamyfin', url: 'https://apps.apple.com/app/id6593660679', note: 'Plays Jellyfin better' } },
  });
  expect(res.ok()).toBeTruthy();

  await login(page.request, { login: 'ana', password: 'ana-password-1' });
  // Make sure Seerr is ticked again so the profile isn't empty.
  await page.request.put('/api/me/selection', { headers: csrf, data: { bundles: ['all'], optOut: [], optIn: [] } });
  await page.goto('/');
  await expect(page.getByText('Updates available')).toBeVisible();
  await expect(page.getByText('Streamyfin is a better option')).toBeVisible();
  await expect(page.getByLabel('Include Jellyfin')).not.toBeChecked();
  await expect(page.getByRole('heading', { name: 'Get these apps' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Get' })).toHaveAttribute('href', 'https://apps.apple.com/app/id6593660679');

  // Ticking the web clip keeps both; the app suggestion goes away.
  await page.getByLabel('Include Jellyfin').check();
  await expect(page.getByLabel('Include Jellyfin')).toBeChecked();
  await expect(page.getByRole('heading', { name: 'Get these apps' })).toHaveCount(0);
  await page.getByLabel('Include Jellyfin').uncheck();

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Install' }).click();
  const xml = await (await (await download).createReadStream()).toArray().then((c) => Buffer.concat(c).toString('utf8'));
  expect(xml).not.toContain('jellyfin.example.com');
  expect(xml).toContain('seerr.example.com');
  await expect(page.getByRole('heading', { name: 'Also get these apps' })).toBeVisible();
});

test('settings: edit your profile and pick a theme', async ({ page }) => {
  await login(page.request, { login: 'ana', password: 'ana-password-1' });
  await page.goto('/settings');
  await page.getByLabel('Display name').fill('Ana Banana');
  await page.getByLabel('Email').fill('ana@example.com');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Profile saved.')).toBeVisible();
  const me = await (await page.request.get('/api/auth/me')).json();
  expect(me.user).toMatchObject({ displayName: 'Ana Banana', email: 'ana@example.com', emailVerified: false });

  await page.getByRole('radio', { name: 'Dark' }).click();
  await page.getByRole('button', { name: /Command/ }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'command-dark');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'command-dark');
});

test('profile preview: users see their own, admins see anyone', async ({ page, request }) => {
  await login(page.request, { login: 'ana', password: 'ana-password-1' });
  await page.goto('/');
  await page.getByRole('button', { name: 'Preview profile' }).click();
  await expect(page.getByRole('heading', { name: 'Profile preview' })).toBeVisible();
  await expect(page.locator('pre')).toContainText('<string>dev.berest.homeclip.ana</string>');
  await expect(page.getByRole('link', { name: 'Download .mobileconfig' })).toHaveAttribute('href', '/api/me/profile?download=1');

  await login(request);
  const users = await (await request.get('/api/admin/users')).json();
  const ana = users.find((u: { username: string }) => u.username === 'ana');
  const raw = await request.get(`/api/admin/users/${ana.id}/profile?download=1`);
  expect(raw.headers()['content-type']).toContain('application/x-apple-aspen-config');
  expect(await raw.text()).toContain('Homeclip (Ana Banana)');
  expect((await page.request.get(`/api/admin/users/${ana.id}/profile`)).status()).toBe(403);
});

test('SSO: a stranger gets an account and their matching groups', async ({ page, request }) => {
  await login(request);
  const clips = await (await request.get('/api/admin/clips')).json();
  const seerr = clips.find((c: { name: string }) => c.name === 'Seerr');
  const group = await (await request.post('/api/admin/groups', { headers: csrf, data: { name: 'Media Users', userIds: [] } })).json();
  await request.put(`/api/admin/groups/${group.id}/grants`, { headers: csrf, data: { bundleIds: [], clipIds: [seerr.id] } });

  await request.put(`${IDP}/user`, {
    data: { sub: 'nia-1', preferred_username: 'nia', name: 'Nia', email: 'nia@example.com', email_verified: false, groups: ['media-users'] },
  });
  await page.goto('/login');
  await page.getByRole('link', { name: 'Sign in with Mock' }).click();
  await expect(page.getByRole('heading', { name: /Hi Nia/ })).toBeVisible();
  await expect(page.getByText('1 clip selected')).toBeVisible();

  // No password yet, so none is asked for.
  await page.goto('/settings');
  await page.getByRole('link', { name: 'Set a password' }).click();
  await expect(page.getByLabel('Current password')).toHaveCount(0);
  await page.getByLabel('New password', { exact: true }).fill('nia-password-1');
  await page.getByLabel('Repeat new password').fill('nia-password-1');
  await page.getByRole('button', { name: 'Save password' }).click();
  await expect(page.getByRole('heading', { name: /Hi Nia/ })).toBeVisible();
});

test("SSO: a temporary password the user never got doesn't block them", async ({ page, request }) => {
  await login(request);
  const created = await request.post('/api/admin/users', { headers: csrf, data: { username: 'leo', email: 'leo@example.com' } });
  expect(created.ok()).toBeTruthy();
  await request.put(`${IDP}/user`, { data: { sub: 'leo-1', preferred_username: 'leo', name: 'Leo', email: 'leo@example.com', email_verified: true, groups: [] } });
  await page.goto('/login');
  await page.getByRole('link', { name: 'Sign in with Mock' }).click();
  await expect(page.getByRole('heading', { name: 'Nothing here yet' })).toBeVisible();
  expect((await (await page.request.get('/api/auth/me')).json()).user.username).toBe('leo');
});

import { DEFAULT_SETTINGS } from '@homeclip/shared';
import { describe, expect, it } from 'vitest';
import { buildMobileconfig } from './mobileconfig.js';
import { toPlist } from './plist.js';

const owner = { username: 'ana', displayName: 'Ana <3', profileUuid: 'PROFILE-UUID' };
const clip = {
  name: 'Jelly & Fin',
  slug: 'jellyfin',
  url: 'https://jelly.example.com/?a=1&b=2',
  description: null,
  fullScreen: true,
  isRemovable: false,
  payloadUuid: 'CLIP-UUID',
  icon: Buffer.from('png-bytes'),
};

describe('toPlist', () => {
  it('serializes scalars, arrays, dicts and data', () => {
    const xml = toPlist({ a: 'x', b: true, c: 1, d: [false], e: Buffer.from('hi'), skip: undefined });
    expect(xml).toContain('<key>a</key>\n\t<string>x</string>');
    expect(xml).toContain('<true/>');
    expect(xml).toContain('<integer>1</integer>');
    expect(xml).toContain('<array>\n\t\t<false/>\n\t</array>');
    expect(xml).toContain('aGk=');
    expect(xml).not.toContain('skip');
  });
});

describe('buildMobileconfig', () => {
  const xml = buildMobileconfig({ ...DEFAULT_SETTINGS }, owner, [clip]);

  it('uses stable identifiers and UUIDs so installs replace the previous profile', () => {
    expect(xml).toContain('<key>PayloadIdentifier</key>\n\t<string>dev.berest.homeclip.ana</string>');
    expect(xml).toContain('<string>dev.berest.homeclip.ana.jellyfin</string>');
    expect(xml).toContain('<string>PROFILE-UUID</string>');
    expect(xml).toContain('<string>CLIP-UUID</string>');
  });

  it('matches the Shortcut template fields', () => {
    for (const s of [
      '<string>com.apple.webClip.managed</string>',
      '<key>IgnoreManifestScope</key>\n\t\t\t<true/>',
      '<key>Precomposed</key>\n\t\t\t<false/>',
      '<key>IsRemovable</key>\n\t\t\t<false/>',
      '<string>Configuration</string>',
      "<string>Choose &apos;Install&apos; and enter passcode if prompted.</string>",
      '<string>Berni</string>',
    ]) {
      expect(xml).toContain(s);
    }
  });

  it('escapes user text', () => {
    expect(xml).toContain('<string>Jelly &amp; Fin</string>');
    expect(xml).toContain('https://jelly.example.com/?a=1&amp;b=2');
    expect(xml).toContain('<string>Homeclip (Ana &lt;3)</string>');
  });

  it('embeds the icon as base64 data and omits it when missing', () => {
    expect(xml).toContain(Buffer.from('png-bytes').toString('base64'));
    expect(buildMobileconfig({ ...DEFAULT_SETTINGS }, owner, [{ ...clip, icon: null }])).not.toContain('<key>Icon</key>');
  });
});

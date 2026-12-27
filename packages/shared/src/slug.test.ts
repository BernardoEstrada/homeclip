import { describe, expect, it } from 'vitest';
import { groupSlug, isSlug, slugify } from './slug.js';

describe('slugify', () => {
  it('lowercases and dashes', () => expect(slugify('Jellyfin (4K)')).toBe('jellyfin-4k'));
  it('strips accents', () => expect(slugify('Fotos Mamá')).toBe('fotos-mama'));
  it('never returns empty', () => expect(slugify('!!!')).toBe('clip'));
  it('produces valid slugs', () => expect(isSlug(slugify('  Home Assistant  '))).toBe(true));
});

describe('groupSlug', () => {
  it('matches names and slugs alike', () => {
    expect(groupSlug('Media Users')).toBe('media-users');
    expect(groupSlug('media-users')).toBe('media-users');
  });
  it('has no fallback, so unusable names never match each other', () => {
    expect(groupSlug('家族')).toBeNull();
    expect(groupSlug('!!!')).toBeNull();
  });
  it('does not truncate', () => expect(groupSlug('a'.repeat(70))).toHaveLength(70));
});

import { describe, expect, it } from 'vitest';
import { isSlug, slugify } from './slug.js';

describe('slugify', () => {
  it('lowercases and dashes', () => expect(slugify('Jellyfin (4K)')).toBe('jellyfin-4k'));
  it('strips accents', () => expect(slugify('Fotos Mamá')).toBe('fotos-mama'));
  it('never returns empty', () => expect(slugify('!!!')).toBe('clip'));
  it('produces valid slugs', () => expect(isSlug(slugify('  Home Assistant  '))).toBe(true));
});

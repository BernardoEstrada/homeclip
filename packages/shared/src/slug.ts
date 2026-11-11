import { SLUG_PATTERN } from './constants.js';

/** "Jellyfin (4K)" → "jellyfin-4k". */
export function slugify(input: string): string {
  return (
    input
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64)
      .replace(/-+$/, '') || 'clip'
  );
}

export function isSlug(value: string): boolean {
  return SLUG_PATTERN.test(value);
}

import { SLUG_PATTERN } from './constants.js';

const dashed = (input: string): string =>
  input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

/** "Jellyfin (4K)" → "jellyfin-4k". */
export function slugify(input: string): string {
  return dashed(input).slice(0, 64).replace(/-+$/, '') || 'clip';
}

/**
 * What a group is matched by against OIDC groups: "Media Users" → "media-users".
 * Null when the name has no usable characters: such a group must match nothing, so unlike
 * `slugify` there is no fallback, and no truncation that could make two names equal.
 */
export function groupSlug(name: string): string | null {
  return dashed(name) || null;
}

export function isSlug(value: string): boolean {
  return SLUG_PATTERN.test(value);
}

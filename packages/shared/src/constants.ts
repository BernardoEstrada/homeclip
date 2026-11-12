/** Header every cookie-authenticated mutating request must carry (CSRF defence). */
export const CSRF_HEADER = 'x-homeclip-request';

/** First path segments the React app renders. */
export const SPA_ROUTE_PREFIXES = ['login', 'change-password', 'settings', 'admin'] as const;

/** The virtual bundle that means "every clip I can see". */
export const ALL_BUNDLE = 'all';

export const SUBJECT_TYPES = ['user', 'group'] as const;
export type SubjectType = (typeof SUBJECT_TYPES)[number];

export const TARGET_TYPES = ['clip', 'bundle'] as const;
export type TargetType = (typeof TARGET_TYPES)[number];

export const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;
export const USERNAME_PATTERN = /^[a-z0-9][a-z0-9._-]{1,31}$/;

/** Icon editor limits (fractions of the icon size). */
export const ICON_SIZE = 512;
export const ICON_MAX_PADDING = 0.4;
export const ICON_MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

export const DEFAULT_SETTINGS = {
  organization: 'Berni',
  consentText: "Choose 'Install' and enter passcode if prompted.",
  profileName: 'Homeclip ({name})',
  profileDescription: 'Turn any website into an app on your home screen',
  identifierPrefix: 'dev.berest.homeclip',
} as const;

import type { SubjectType, TargetType } from './constants.js';
import type { z } from 'zod';
import type { settingsSchema } from './schemas.js';

export type Settings = z.infer<typeof settingsSchema>;

export interface Me {
  id: string;
  username: string;
  displayName: string;
  email: string | null;
  /** False when neither an admin nor the OIDC provider vouches for it; only verified emails are used for SSO matching. */
  emailVerified: boolean;
  isAdmin: boolean;
  mustChangePassword: boolean;
  /** False for accounts created by SSO that never set one. */
  hasPassword: boolean;
}

export interface AdminUser extends Me {
  groupIds: string[];
  createdAt: string;
  lastLoginAt: string | null;
  lastInstallAt: string | null;
}

export interface TempPasswordResult {
  user: AdminUser;
  temporaryPassword: string;
}

export interface IconView {
  id: string;
  background: string;
  padding: number;
  /** Rendered 512×512 PNG. */
  url: string;
  /** Uploaded original, for the editor preview. */
  originalUrl: string;
  /** True when the original has transparent edges. */
  transparent: boolean;
}

export interface ClipView {
  id: string;
  name: string;
  slug: string;
  url: string;
  description: string | null;
  fullScreen: boolean;
  isRemovable: boolean;
  icon: IconView | null;
  /** A native app that does the job better, offered instead of the web clip. */
  suggestedApp: SuggestedApp | null;
  updatedAt: string;
}

export interface SuggestedApp {
  name: string;
  /** App Store link (https://apps.apple.com/… or itms-apps://…). */
  url: string;
  note: string | null;
}

export interface BundleView {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  clipIds: string[];
}

export interface GroupView {
  id: string;
  name: string;
  userIds: string[];
}

export interface GrantView {
  id: string;
  subjectType: SubjectType;
  subjectId: string;
  targetType: TargetType;
  targetId: string;
}

export interface SubjectGrants {
  clipIds: string[];
  bundleIds: string[];
}

/** What a user sees on their home page. */
export interface Catalog {
  /** Bundles with at least one visible clip; `clipIds` only lists visible clips. "all" comes first. */
  bundles: BundleView[];
  clips: ClipView[];
  selection: { bundles: string[]; optOut: string[]; optIn: string[] };
  /** Clip ids the current selection installs. */
  selectedClipIds: string[];
  /** Clips in the ticked bundles whose suggested app the user should get (not installed as web clips). */
  suggestedAppClipIds: string[];
  lastInstallAt: string | null;
  /** The install set or its content changed since the last install. */
  changedSinceInstall: boolean;
}

export interface InstallTicket {
  url: string;
  clipCount: number;
  /** Clip ids whose suggested App Store apps to show after installing. */
  suggestedAppClipIds: string[];
}

export interface MetaInfo {
  serviceName: string;
  version: string;
  passwordLogin: boolean;
  oidc: { enabled: boolean; label: string };
}

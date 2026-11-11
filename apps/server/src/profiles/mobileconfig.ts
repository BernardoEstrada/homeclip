import type { Settings } from '@homeclip/shared';
import { toPlist } from './plist.js';

export interface ProfileClip {
  name: string;
  slug: string;
  url: string;
  description: string | null;
  fullScreen: boolean;
  isRemovable: boolean;
  payloadUuid: string;
  /** Rendered 512×512 PNG, or null to let iOS use a screenshot. */
  icon: Buffer | null;
}

export interface ProfileOwner {
  username: string;
  displayName: string;
  profileUuid: string;
}

export const profileIdentifier = (settings: Settings, owner: ProfileOwner) => `${settings.identifierPrefix}.${owner.username}`;

export const profileDisplayName = (settings: Settings, owner: ProfileOwner) =>
  settings.profileName.replaceAll('{name}', owner.displayName).replaceAll('{username}', owner.username);

/**
 * Builds the configuration profile (SPEC §6.3) from the template the iOS Shortcut used: one
 * com.apple.webClip.managed payload per clip inside one Configuration profile. Stable identifiers
 * and UUIDs make a re-install replace the previous profile (and its clips) instead of adding one.
 */
export function buildMobileconfig(settings: Settings, owner: ProfileOwner, clips: ProfileClip[]): string {
  const identifier = profileIdentifier(settings, owner);
  return toPlist({
    ConsentText: settings.consentText ? { default: settings.consentText } : undefined,
    PayloadContent: clips.map((c) => ({
      FullScreen: c.fullScreen,
      Icon: c.icon ?? undefined,
      IgnoreManifestScope: true,
      IsRemovable: c.isRemovable,
      Label: c.name,
      PayloadDescription: c.description || settings.profileDescription,
      PayloadDisplayName: `Web Clip (${c.name})`,
      PayloadIdentifier: `${identifier}.${c.slug}`,
      PayloadOrganization: settings.organization,
      PayloadType: 'com.apple.webClip.managed',
      PayloadUUID: c.payloadUuid,
      PayloadVersion: 1,
      Precomposed: false,
      URL: c.url,
    })),
    PayloadDescription: settings.profileDescription,
    PayloadDisplayName: profileDisplayName(settings, owner),
    PayloadIdentifier: identifier,
    PayloadOrganization: settings.organization,
    PayloadRemovalDisallowed: false,
    PayloadType: 'Configuration',
    PayloadUUID: owner.profileUuid,
    PayloadVersion: 1,
  });
}

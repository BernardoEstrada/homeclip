import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  type BundleView,
  type Catalog,
  type InstallTicket,
  type Selection,
  selectedClipIds,
  slugify,
  suggestedAppClipIds,
  visibleBundles,
  visibleClipIds,
} from '@homeclip/shared';
import { eq } from 'drizzle-orm';
import { GrantsService } from '../access/grants.service.js';
import { BundlesService } from '../bundles/bundles.service.js';
import { type ClipWithIcon, ClipsService, toClipView } from '../clips/clips.service.js';
import { Signer, sha256Hex } from '../common/crypto.js';
import { iso, jsonList, type UserRow } from '../common/http.js';
import { DATABASE, type Database } from '../db/database.js';
import { IconsService } from '../icons/icons.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { UsersService } from '../users/users.service.js';
import { buildMobileconfig, profileDisplayName } from './mobileconfig.js';

const TICKET_TTL_MS = 10 * 60_000;
const DEFAULT_SELECTION: Selection = { bundles: ['all'], optOut: [], optIn: [] };

interface ViewerState {
  user: UserRow;
  clips: ClipWithIcon[];
  bundles: BundleView[];
  visible: Set<string>;
  order: string[];
  /** Clips that suggest a native app. */
  suggested: Set<string>;
  selection: Selection;
  lastInstallAt: Date | null;
  lastInstallFingerprint: string | null;
}

/** Catalog, selection and profile generation for one user (SPEC §6). */
@Injectable()
export class ProfilesService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly clips: ClipsService,
    private readonly bundles: BundlesService,
    private readonly grants: GrantsService,
    private readonly users: UsersService,
    private readonly icons: IconsService,
    private readonly settings: SettingsService,
    private readonly signer: Signer,
  ) {}

  private async state(user: UserRow): Promise<ViewerState> {
    const { db, t } = this.database;
    const [clips, bundles, grants, groupIds, [sel]] = await Promise.all([
      this.clips.all(),
      this.bundles.all(),
      this.grants.all(),
      this.users.groupIdsOf(user.id),
      db.select().from(t.selections).where(eq(t.selections.userId, user.id)).limit(1),
    ]);
    const order = clips.map((c) => c.clip.id);
    const visible = visibleClipIds({ id: user.id, isAdmin: user.isAdmin, groupIds }, grants, bundles, order);
    return {
      user,
      clips,
      bundles,
      visible,
      order,
      suggested: new Set(clips.filter((c) => c.clip.suggestedAppName && c.clip.suggestedAppUrl).map((c) => c.clip.id)),
      selection: sel
        ? { bundles: jsonList(sel.bundles), optOut: jsonList(sel.optOut), optIn: jsonList(sel.optIn) }
        : DEFAULT_SELECTION,
      lastInstallAt: sel?.lastInstallAt ?? null,
      lastInstallFingerprint: sel?.lastInstallFingerprint ?? null,
    };
  }

  private chosen(s: ViewerState): ClipWithIcon[] {
    const ids = new Set(selectedClipIds(s.selection, s.bundles, s.visible, s.order, s.suggested));
    return s.clips.filter((c) => ids.has(c.clip.id));
  }

  private suggestedApps(s: ViewerState): string[] {
    return suggestedAppClipIds(s.selection, s.bundles, s.visible, s.order, s.suggested);
  }

  /** Changes whenever anything that ends up in the profile changes. */
  private async fingerprint(s: ViewerState, chosen: ClipWithIcon[]): Promise<string> {
    const settings = await this.settings.get();
    return sha256Hex(
      JSON.stringify({
        settings,
        user: [s.user.username, s.user.displayName, s.user.profileUuid],
        clips: chosen.map(({ clip, icon }) => [clip.id, clip.updatedAt.getTime(), icon?.renderedSha ?? null]),
      }),
    );
  }

  async catalog(user: UserRow): Promise<Catalog> {
    const s = await this.state(user);
    const chosen = this.chosen(s);
    const fp = await this.fingerprint(s, chosen);
    const bundles = visibleBundles(s.bundles, s.visible, s.order).map((b) =>
      b.id === 'all'
        ? { id: 'all', name: 'All', slug: 'all', description: 'Everything available to you', clipIds: [...b.clipIds] }
        : (b as BundleView),
    );
    return {
      bundles,
      clips: s.clips.filter((c) => s.visible.has(c.clip.id)).map(toClipView),
      selection: { bundles: [...s.selection.bundles], optOut: [...s.selection.optOut], optIn: [...(s.selection.optIn ?? [])] },
      selectedClipIds: chosen.map((c) => c.clip.id),
      suggestedAppClipIds: this.suggestedApps(s),
      lastInstallAt: iso(s.lastInstallAt),
      changedSinceInstall: !!s.lastInstallFingerprint && s.lastInstallFingerprint !== fp,
    };
  }

  async saveSelection(user: UserRow, selection: Selection): Promise<Catalog> {
    const { db, t } = this.database;
    const values = {
      bundles: JSON.stringify([...new Set(selection.bundles)]),
      optOut: JSON.stringify([...new Set(selection.optOut)]),
      optIn: JSON.stringify([...new Set(selection.optIn ?? [])]),
      updatedAt: new Date(),
    };
    await db
      .insert(t.selections)
      .values({ userId: user.id, ...values })
      .onConflictDoUpdate({ target: t.selections.userId, set: values });
    return this.catalog(user);
  }

  /** Records the install and returns a short-lived download link for the profile. */
  async install(user: UserRow): Promise<InstallTicket> {
    const s = await this.state(user);
    const chosen = this.chosen(s);
    if (!chosen.length) throw new BadRequestException('Pick at least one clip to install.');
    const now = new Date();
    const record = { lastInstallAt: now, lastInstallFingerprint: await this.fingerprint(s, chosen) };
    const { db, t } = this.database;
    await db
      .insert(t.selections)
      .values({
        userId: user.id,
        bundles: JSON.stringify(s.selection.bundles),
        optOut: JSON.stringify(s.selection.optOut),
        optIn: JSON.stringify(s.selection.optIn ?? []),
        updatedAt: now,
        ...record,
      })
      .onConflictDoUpdate({ target: t.selections.userId, set: record });
    const token = this.signer.sign('profile', { u: user.id }, TICKET_TTL_MS);
    return {
      url: `/api/profiles/${token}/${await this.filename(user)}`,
      clipCount: chosen.length,
      suggestedAppClipIds: this.suggestedApps(s),
    };
  }

  /** Resolves a download link to the profile XML. */
  async download(token: string): Promise<{ xml: string; filename: string }> {
    const data = this.signer.verify<{ u: string }>('profile', token);
    if (!data) throw new NotFoundException('This download link expired. Tap Install again.');
    const user = await this.users.byId(data.u);
    return { xml: await this.render(user), filename: await this.filename(user) };
  }

  /** The profile a user's current selection produces (also the admin preview). */
  async render(user: UserRow): Promise<string> {
    const s = await this.state(user);
    const chosen = this.chosen(s);
    const settings = await this.settings.get();
    const clips = await Promise.all(
      chosen.map(async ({ clip, icon }) => ({
        name: clip.name,
        slug: clip.slug,
        url: clip.url,
        description: clip.description,
        fullScreen: clip.fullScreen,
        isRemovable: clip.isRemovable,
        payloadUuid: clip.payloadUuid,
        icon: icon ? await this.icons.readFile(icon.renderedSha).catch(() => null) : null,
      })),
    );
    return buildMobileconfig(settings, user, clips);
  }

  async filename(user: UserRow): Promise<string> {
    const settings = await this.settings.get();
    return `${slugify(profileDisplayName(settings, user))}.mobileconfig`;
  }
}

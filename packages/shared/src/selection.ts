import { ALL_BUNDLE, type SubjectType, type TargetType } from './constants.js';

/**
 * Pure visibility & selection rules (SPEC §5, §6.1). Used by the server for every decision and by
 * the web app to show the effect of a selection change instantly.
 */

export interface Viewer {
  id: string;
  isAdmin: boolean;
  groupIds: readonly string[];
}

export interface GrantLike {
  subjectType: SubjectType;
  subjectId: string;
  targetType: TargetType;
  targetId: string;
}

export interface BundleLike {
  id: string;
  slug: string;
  clipIds: readonly string[];
}

/** Clips the viewer may see: admins see all; others see the union of their own and their groups' grants. */
export function visibleClipIds(
  viewer: Viewer,
  grants: readonly GrantLike[],
  bundles: readonly BundleLike[],
  allClipIds: readonly string[],
): Set<string> {
  if (viewer.isAdmin) return new Set(allClipIds);
  const existing = new Set(allClipIds);
  const groups = new Set(viewer.groupIds);
  const bundleById = new Map(bundles.map((b) => [b.id, b]));
  const out = new Set<string>();
  for (const g of grants) {
    const applies = g.subjectType === 'user' ? g.subjectId === viewer.id : groups.has(g.subjectId);
    if (!applies) continue;
    if (g.targetType === 'clip') {
      if (existing.has(g.targetId)) out.add(g.targetId);
    } else {
      for (const c of bundleById.get(g.targetId)?.clipIds ?? []) if (existing.has(c)) out.add(c);
    }
  }
  return out;
}

/** Bundles as the viewer sees them: invisible clips removed, empty bundles dropped, virtual "all" first. */
export function visibleBundles<B extends BundleLike>(
  bundles: readonly B[],
  visible: ReadonlySet<string>,
  orderedClipIds: readonly string[],
): Array<B | (BundleLike & { id: typeof ALL_BUNDLE })> {
  const all = { id: ALL_BUNDLE, slug: ALL_BUNDLE, clipIds: orderedClipIds.filter((c) => visible.has(c)) } as const;
  const rest = bundles
    .map((b) => ({ ...b, clipIds: b.clipIds.filter((c) => visible.has(c)) }))
    .filter((b) => b.clipIds.length > 0);
  return all.clipIds.length ? [all, ...rest] : rest;
}

export interface Selection {
  bundles: readonly string[];
  optOut: readonly string[];
  /** Clips with a suggested native app the user still wants as a web clip. */
  optIn?: readonly string[];
}

/** Visible clips in the ticked bundles, before opt-outs and suggested-app rules, in clip order. */
export function coveredClipIds(
  selection: Pick<Selection, 'bundles'>,
  bundles: readonly BundleLike[],
  visible: ReadonlySet<string>,
  orderedClipIds: readonly string[],
): string[] {
  const ticked = new Set(selection.bundles);
  const covered = new Set<string>();
  if (ticked.has(ALL_BUNDLE)) for (const c of visible) covered.add(c);
  for (const b of bundles) {
    if (!ticked.has(b.slug)) continue;
    for (const c of b.clipIds) if (visible.has(c)) covered.add(c);
  }
  return orderedClipIds.filter((c) => covered.has(c));
}

/**
 * Clips a selection installs (SPEC §6.1): the ticked bundles' visible clips, minus opt-outs, minus
 * clips that suggest a native app unless the user opted in to the web clip too. Clip order.
 */
export function selectedClipIds(
  selection: Selection,
  bundles: readonly BundleLike[],
  visible: ReadonlySet<string>,
  orderedClipIds: readonly string[],
  suggested: ReadonlySet<string> = new Set(),
): string[] {
  const optOut = new Set(selection.optOut);
  const optIn = new Set(selection.optIn ?? []);
  return coveredClipIds(selection, bundles, visible, orderedClipIds).filter(
    (c) => !optOut.has(c) && (!suggested.has(c) || optIn.has(c)),
  );
}

/** Covered clips that suggest a native app and aren't installed as web clips: "get these apps". */
export function suggestedAppClipIds(
  selection: Selection,
  bundles: readonly BundleLike[],
  visible: ReadonlySet<string>,
  orderedClipIds: readonly string[],
  suggested: ReadonlySet<string>,
): string[] {
  const chosen = new Set(selectedClipIds(selection, bundles, visible, orderedClipIds, suggested));
  return coveredClipIds(selection, bundles, visible, orderedClipIds).filter((c) => suggested.has(c) && !chosen.has(c));
}

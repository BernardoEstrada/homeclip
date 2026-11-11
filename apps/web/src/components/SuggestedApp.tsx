import { ExternalLink, Smartphone } from '@bernardoestrada/design-system/icons';
import type { ClipView, SuggestedApp } from '@homeclip/shared';
import { ClipIcon } from './ClipIcon';

/** One-line note under a clip: "<App> is a better option". */
export function SuggestedAppHint({ app }: { app: SuggestedApp }) {
  return (
    <span className="mt-0.5 flex items-center gap-1 text-xs text-primary">
      <Smartphone className="size-3.5 shrink-0" />
      <span className="truncate">{app.name} is a better option</span>
    </span>
  );
}

/** The App Store link for a clip's suggested app. */
export function SuggestedAppCard({ clip, compact = false }: { clip: ClipView; compact?: boolean }) {
  const app = clip.suggestedApp!;
  return (
    <div className="flex items-center gap-3 rounded-box border border-base-300 bg-base-100 p-3">
      {!compact && <ClipIcon clip={clip} size={40} />}
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{app.name}</span>
        <span className="block text-xs opacity-60">{app.note || `Instead of the ${clip.name} web clip`}</span>
      </span>
      <a className="btn btn-sm btn-primary" href={app.url} target="_blank" rel="noopener noreferrer">
        Get <ExternalLink className="size-3.5" />
      </a>
    </div>
  );
}

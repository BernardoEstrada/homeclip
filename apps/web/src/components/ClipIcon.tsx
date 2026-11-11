import { MaskableIcon } from '@bernardoestrada/design-system';
import { Globe } from '@bernardoestrada/design-system/icons';
import type { ClipView } from '@homeclip/shared';

/** A clip's rendered icon in the iOS shape, or a placeholder when it has none. */
export function ClipIcon({ clip, size = 48 }: { clip: Pick<ClipView, 'icon' | 'name'>; size?: number }) {
  if (clip.icon) return <MaskableIcon src={clip.icon.url} shape="ios" size={size} alt={clip.name} />;
  return (
    <span
      className="grid shrink-0 place-items-center rounded-[22%] bg-base-300 text-base-content/50"
      style={{ width: size, height: size }}
      aria-label={`${clip.name} (no icon)`}
    >
      <Globe style={{ width: size * 0.45, height: size * 0.45 }} />
    </span>
  );
}

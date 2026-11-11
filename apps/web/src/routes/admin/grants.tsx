import { ChipGroup, Loading } from '@bernardoestrada/design-system';
import type { SubjectGrants } from '@homeclip/shared';
import { useBundles, useClips } from '../../lib/queries';

/** Pick the bundles and individual clips a user or group may see. */
export function GrantPicker({ value, onChange }: { value: SubjectGrants | null; onChange: (v: SubjectGrants) => void }) {
  const bundles = useBundles();
  const clips = useClips();
  if (!value || bundles.isLoading || clips.isLoading) return <Loading size="sm" />;
  return (
    <div className="flex flex-col gap-3">
      <div>
        <div className="mb-1 text-xs font-medium opacity-70">Bundles</div>
        {bundles.data?.length ? (
          <ChipGroup aria-label="Granted bundles" options={bundles.data.map((b) => ({ value: b.id, label: b.name }))} value={value.bundleIds} onChange={(bundleIds) => onChange({ ...value, bundleIds })} />
        ) : (
          <p className="text-sm opacity-60">No bundles yet.</p>
        )}
      </div>
      <div>
        <div className="mb-1 text-xs font-medium opacity-70">Individual clips</div>
        {clips.data?.length ? (
          <ChipGroup
            aria-label="Granted clips"
            variant="secondary"
            size="xs"
            options={clips.data.map((c) => ({ value: c.id, label: c.name }))}
            value={value.clipIds}
            onChange={(clipIds) => onChange({ ...value, clipIds })}
          />
        ) : (
          <p className="text-sm opacity-60">No clips yet.</p>
        )}
      </div>
    </div>
  );
}

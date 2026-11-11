import { ColorPicker, FileDrop, MaskableIcon, MaskablePreview, Toggle } from '@bernardoestrada/design-system';
import { ImagePlus, RotateCcw } from '@bernardoestrada/design-system/icons';
import { ICON_MAX_PADDING, type IconView } from '@homeclip/shared';
import { useState } from 'react';
import { api, errorText } from '../../lib/api';

export interface IconDraft {
  icon: IconView;
  background: string;
  padding: number;
}

export const iconDirty = (d: IconDraft | null) => !!d && (d.background !== d.icon.background || d.padding !== d.icon.padding);

/** Saves editor settings (re-renders the icon on the server) when they changed. */
export async function commitIcon(d: IconDraft | null): Promise<string | null> {
  if (!d) return null;
  if (iconDirty(d)) await api<IconView>(`/icons/${d.icon.id}`, { method: 'PATCH', body: { background: d.background, padding: d.padding } });
  return d.icon.id;
}

const presets = ['#ffffff', '#000000', '#111827', '#f3f4f6', '#4f46e5', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#ec4899'];

/**
 * Maskable icon editor in the spirit of Progressier's: upload a PNG, pick a background and padding,
 * check it in every launcher shape with the safe zone. The preview uses the uploaded original with
 * the same geometry the server renders.
 */
export function IconEditor({ value, onChange }: { value: IconDraft | null; onChange: (d: IconDraft | null) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [safeZone, setSafeZone] = useState(true);

  const upload = async (file: File) => {
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append('file', file);
      const icon = await api<IconView>('/icons', { body: form });
      onChange({ icon, background: icon.background, padding: icon.padding });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  if (!value) {
    return (
      <FileDrop
        accept="image/png,.png"
        disabled={busy}
        error={error ?? undefined}
        hint="PNG, at least 48×48. Square, maskable images work best."
        onFiles={([f]) => f && void upload(f)}
        prompt={busy ? 'Uploading…' : 'Drop a PNG here or click to choose'}
      />
    );
  }

  const { icon, background, padding } = value;
  const set = (patch: Partial<IconDraft>) => onChange({ ...value, ...patch });
  return (
    <div className="flex flex-col gap-4 sm:flex-row">
      <div className="flex flex-col items-center gap-2">
        <div className="rounded-box border border-base-300 bg-base-200 p-2">
          <MaskableIcon src={icon.originalUrl} shape="square" size={160} background={background} padding={padding} showSafeZone={safeZone} alt="Icon preview" />
        </div>
        <FileDrop accept="image/png,.png" disabled={busy} onFiles={([f]) => f && void upload(f)} className="!p-2" error={error ?? undefined}>
          <span className="flex items-center gap-1 text-xs">
            <ImagePlus className="size-4" /> {busy ? 'Uploading…' : 'Replace'}
          </span>
        </FileDrop>
      </div>
      <div className="min-w-0 flex-1">
        <ColorPicker label="Background" size="md" value={background} presets={presets} onChange={(c) => c && set({ background: c })} />
        <fieldset className="fieldset">
          <label className="fieldset-label" htmlFor="icon-padding">
            Padding · {Math.round(padding * 100)}%
          </label>
          <input
            id="icon-padding"
            type="range"
            className="range range-sm range-primary"
            min={0}
            max={ICON_MAX_PADDING}
            step={0.01}
            value={padding}
            onChange={(e) => set({ padding: Number(e.target.value) })}
          />
        </fieldset>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <Toggle size="sm" label="Safe zone" checked={safeZone} onChange={(e) => setSafeZone(e.target.checked)} />
          {iconDirty(value) && (
            <button type="button" className="btn btn-ghost btn-xs" onClick={() => set({ background: icon.background, padding: icon.padding })}>
              <RotateCcw className="size-3.5" /> Reset
            </button>
          )}
          <button type="button" className="btn btn-ghost btn-xs" onClick={() => onChange(null)}>
            Remove icon
          </button>
        </div>
        <MaskablePreview
          className="mt-4"
          src={icon.originalUrl}
          background={background}
          padding={padding}
          size={52}
          showSafeZone={safeZone}
        />
      </div>
    </div>
  );
}

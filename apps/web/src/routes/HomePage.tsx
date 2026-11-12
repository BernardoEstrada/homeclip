import { Alert, Button, ChipGroup, Loading, Modal, useToast } from '@bernardoestrada/design-system';
import { Download, FileCode, Layers, RefreshCw, Smartphone } from '@bernardoestrada/design-system/icons';
import { ProfilePreview } from '../components/ProfilePreview';
import { type Catalog, type ClipView, coveredClipIds, type InstallTicket, selectedClipIds, suggestedAppClipIds } from '@homeclip/shared';
import { SuggestedAppCard, SuggestedAppHint } from '../components/SuggestedApp';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { ClipIcon } from '../components/ClipIcon';
import { api, errorText } from '../lib/api';
import { host, plural, timeAgo } from '../lib/format';
import { keys, useCatalog, useMe } from '../lib/queries';

/**
 * The user's page: pick bundles, untick clips, install. The selection auto-saves; installing
 * downloads one profile that replaces whatever Homeclip installed before (SPEC §6).
 */
export function HomePage() {
  const me = useMe();
  const catalog = useCatalog();
  const qc = useQueryClient();
  const { toast } = useToast();
  const [installed, setInstalled] = useState<InstallTicket | null>(null);
  const [previewing, setPreviewing] = useState(false);

  // Local copy so ticks respond instantly; the server copy catches up in the background.
  const [local, setLocal] = useState<Catalog['selection'] | null>(null);
  const save = useMutation({
    mutationFn: (selection: Catalog['selection']) => api<Catalog>('/me/selection', { method: 'PUT', body: selection }),
    onError: (err) => {
      setLocal(null);
      toast({ variant: 'error', message: errorText(err) });
    },
    onSuccess: (data) => qc.setQueryData(keys.catalog, data),
  });

  const install = useMutation({
    mutationFn: () => api<InstallTicket>('/me/install', { method: 'POST' }),
    onSuccess: (ticket) => {
      setInstalled(ticket);
      void qc.invalidateQueries({ queryKey: keys.catalog });
      // A navigation (not fetch) so Safari hands the profile to iOS Settings.
      window.location.assign(ticket.url);
    },
    onError: (err) => toast({ variant: 'error', message: errorText(err) }),
  });

  const data = catalog.data;
  const selection = local ?? data?.selection;
  const view = useMemo(() => {
    if (!data || !selection) return null;
    const visible = new Set(data.clips.map((c) => c.id));
    const order = data.clips.map((c) => c.id);
    const bundles = data.bundles.filter((b) => b.slug !== 'all');
    const suggested = new Set(data.clips.filter((c) => c.suggestedApp).map((c) => c.id));
    const selected = new Set(selectedClipIds(selection, bundles, visible, order, suggested));
    // Clips covered by the ticked bundles (ticked or not) are listed; others are summarised.
    const covered = new Set(coveredClipIds(selection, bundles, visible, order));
    const apps = suggestedAppClipIds(selection, bundles, visible, order, suggested);
    return { selected, covered, suggested, apps, others: data.clips.length - covered.size };
  }, [data, selection]);

  if (catalog.isLoading) {
    return (
      <div className="grid min-h-[40vh] place-items-center">
        <Loading size="lg" />
      </div>
    );
  }
  if (catalog.error || !data || !view || !selection) return <Alert variant="error">{errorText(catalog.error)}</Alert>;

  const firstName = me.data?.displayName.split(' ')[0];
  const update = (next: Catalog['selection']) => {
    setLocal(next);
    save.mutate(next);
  };
  const setBundles = (bundles: string[]) => update({ ...selection, bundles });
  // Clips with a suggested app are off by default: ticking one records an opt-in, unticking drops it.
  const toggleClip = (id: string, on: boolean) => {
    const optIn = selection.optIn.filter((x) => x !== id);
    const optOut = selection.optOut.filter((x) => x !== id);
    if (view.suggested.has(id)) update({ ...selection, optOut, optIn: on ? [...optIn, id] : optIn });
    else update({ ...selection, optIn, optOut: on ? optOut : [...optOut, id] });
  };
  const clipById = new Map(data.clips.map((c) => [c.id, c]));
  const appClips = (ids: string[]) => ids.map((id) => clipById.get(id)).filter((c): c is ClipView => !!c?.suggestedApp);

  if (!data.clips.length) {
    return (
      <div className="py-16 text-center">
        <Layers className="mx-auto size-10 opacity-40" />
        <h1 className="mt-3 text-xl font-semibold">Nothing here yet</h1>
        <p className="mt-1 opacity-70">An admin hasn't shared any web clips with you.</p>
      </div>
    );
  }

  const listed = data.clips.filter((c) => view.covered.has(c.id));
  const count = view.selected.size;
  return (
    <div className="pb-28">
      <div className="mb-5">
        <h1 className="text-2xl font-bold tracking-tight">Hi {firstName} 👋</h1>
        <p className="opacity-70">Choose what goes on your home screen, then tap Install.</p>
      </div>

      {data.changedSinceInstall && (
        <Alert variant="info" icon={<RefreshCw className="size-5" />} className="mb-5" title="Updates available">
          Something changed since your last install. Install again to update your device.
        </Alert>
      )}

      <section className="mb-6">
        <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide opacity-60">Bundles</h2>
        <ChipGroup
          aria-label="Bundles"
          size="md"
          options={data.bundles.map((b) => ({ value: b.slug, label: b.name, meta: b.clipIds.length }))}
          value={selection.bundles}
          onChange={setBundles}
        />
      </section>

      <section>
        <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide opacity-60">Web clips</h2>
        {listed.length ? (
          <ul className="grid gap-2 sm:grid-cols-2">
            {listed.map((clip) => {
              const on = view.selected.has(clip.id);
              return (
                <li key={clip.id}>
                  <label
                    className={`flex cursor-pointer items-center gap-3 rounded-box border bg-base-100 p-3 transition ${
                      on ? 'border-primary/50' : 'border-base-300 opacity-60'
                    }`}
                  >
                    <ClipIcon clip={clip} size={48} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{clip.name}</span>
                      <span className="block truncate text-xs opacity-60">{clip.description || host(clip.url)}</span>
                      {clip.suggestedApp && <SuggestedAppHint app={clip.suggestedApp} />}
                    </span>
                    <input
                      type="checkbox"
                      className="checkbox checkbox-primary"
                      checked={on}
                      onChange={(e) => toggleClip(clip.id, e.target.checked)}
                      aria-label={`Include ${clip.name}`}
                    />
                  </label>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="rounded-box border border-dashed border-base-300 p-6 text-center opacity-70">Pick a bundle to see its clips.</p>
        )}
        {view.others > 0 && listed.length > 0 && (
          <p className="mt-3 text-sm opacity-60">{plural(view.others, 'more clip')} in other bundles.</p>
        )}
      </section>

      {view.apps.length > 0 && (
        <section className="mt-6">
          <h2 className="text-sm font-semibold uppercase tracking-wide opacity-60">Get these apps</h2>
          <p className="mb-2 text-sm opacity-70">They work better than the web versions. Install them from the App Store.</p>
          <ul className="grid gap-2 sm:grid-cols-2">
            {appClips(view.apps).map((clip) => (
              <li key={clip.id}>
                <SuggestedAppCard clip={clip} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="safe-bottom fixed inset-x-0 bottom-0 z-20 border-t border-base-300 bg-base-100/95 px-4 pt-3 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center gap-3">
          <div className="min-w-0 flex-1 text-sm">
            <div className="font-semibold">{plural(count, 'clip')} selected</div>
            <div className="truncate opacity-60">
              {data.lastInstallAt ? `Last installed ${timeAgo(data.lastInstallAt)}` : 'Not installed on a device yet'}
            </div>
          </div>
          <Button variant="ghost" shape="square" disabled={!count || save.isPending} onClick={() => setPreviewing(true)} aria-label="Preview profile" title="Preview profile">
            <FileCode className="size-5" />
          </Button>
          <Button size="lg" disabled={!count} loading={install.isPending} onClick={() => install.mutate()}>
            <Download className="size-5" />
            Install
          </Button>
        </div>
      </div>

      {previewing && <ProfilePreview src="/api/me/profile" description="What Install puts on this device." onClose={() => setPreviewing(false)} />}

      <Modal open={!!installed} onClose={() => setInstalled(null)} title="Finish in Settings">
        <div className="flex gap-3">
          <Smartphone className="mt-0.5 size-6 shrink-0 text-primary" />
          <ol className="list-decimal space-y-1 pl-4 text-sm">
            <li>If Safari asks, tap <b>Allow</b> to download the profile.</li>
            <li>
              Open <b>Settings</b> → <b>Profile Downloaded</b> (or General → VPN &amp; Device Management).
            </li>
            <li>
              Tap <b>Install</b>. It replaces your previous Homeclip profile, so clips you unticked disappear.
            </li>
          </ol>
        </div>
        {installed && installed.suggestedAppClipIds.length > 0 && (
          <div className="mt-4">
            <h4 className="mb-2 text-sm font-semibold">Also get these apps</h4>
            <ul className="flex flex-col gap-2">
              {appClips(installed.suggestedAppClipIds).map((clip) => (
                <li key={clip.id}>
                  <SuggestedAppCard clip={clip} compact />
                </li>
              ))}
            </ul>
          </div>
        )}
        {installed && (
          <p className="mt-4 text-sm opacity-70">
            {plural(installed.clipCount, 'clip')} in this profile. Didn't download?{' '}
            <a className="link" href={installed.url}>
              Try again
            </a>
            .
          </p>
        )}
      </Modal>
    </div>
  );
}

import { Alert, Badge, Button, ChipGroup, Input, Loading, Modal, Textarea, Toggle, useToast } from '@bernardoestrada/design-system';
import { Pencil, Plus } from '@bernardoestrada/design-system/icons';
import { type ClipView, slugify } from '@homeclip/shared';
import { useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useEffect, useState } from 'react';
import { ClipIcon } from '../../components/ClipIcon';
import { ConfirmModal } from '../../components/ConfirmModal';
import { api, errorText } from '../../lib/api';
import { host } from '../../lib/format';
import { type Access, useAccess, useBundles, useClips } from '../../lib/queries';
import { EmptyState, PageHeader, Section, sameSet, SubjectChips } from './common';
import { commitIcon, type IconDraft, IconEditor } from './IconEditor';

export function ClipsPage() {
  const clips = useClips();
  const bundles = useBundles();
  const [editing, setEditing] = useState<ClipView | 'new' | null>(null);

  return (
    <div>
      <PageHeader
        title="Web clips"
        subtitle="Full-screen web pages that go on the home screen."
        action={
          <Button size="sm" onClick={() => setEditing('new')}>
            <Plus className="size-4" /> New clip
          </Button>
        }
      />
      {clips.isLoading ? (
        <Loading />
      ) : clips.error ? (
        <Alert variant="error">{errorText(clips.error)}</Alert>
      ) : !clips.data?.length ? (
        <EmptyState>No clips yet. Add your first one.</EmptyState>
      ) : (
        <ul className="grid gap-2 md:grid-cols-2">
          {clips.data.map((clip) => {
            const inBundles = (bundles.data ?? []).filter((b) => b.clipIds.includes(clip.id));
            return (
              <li key={clip.id}>
                <button
                  type="button"
                  onClick={() => setEditing(clip)}
                  className="flex w-full items-center gap-3 rounded-box border border-base-300 bg-base-100 p-3 text-left transition hover:border-primary/50"
                >
                  <ClipIcon clip={clip} size={52} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{clip.name}</span>
                    <span className="block truncate text-xs opacity-60">{host(clip.url)}</span>
                    <span className="mt-1 flex flex-wrap gap-1">
                      {clip.suggestedApp && (
                        <Badge size="sm" variant="info">
                          app: {clip.suggestedApp.name}
                        </Badge>
                      )}
                      {inBundles.map((b) => (
                        <Badge key={b.id} size="sm" variant="ghost">
                          {b.name}
                        </Badge>
                      ))}
                    </span>
                  </span>
                  <Pencil className="size-4 opacity-40" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {editing && <ClipModal clip={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function ClipModal({ clip, onClose }: { clip: ClipView | null; onClose: () => void }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const bundles = useBundles();
  const access = useAccess('clips', clip?.id ?? null);
  const [form, setForm] = useState({
    name: clip?.name ?? '',
    url: clip?.url ?? 'https://',
    slug: clip?.slug ?? '',
    description: clip?.description ?? '',
    fullScreen: clip?.fullScreen ?? true,
    isRemovable: clip?.isRemovable ?? true,
  });
  const [suggest, setSuggest] = useState({
    on: !!clip?.suggestedApp,
    name: clip?.suggestedApp?.name ?? '',
    url: clip?.suggestedApp?.url ?? '',
    note: clip?.suggestedApp?.note ?? '',
  });
  const [icon, setIcon] = useState<IconDraft | null>(clip?.icon ? { icon: clip.icon, background: clip.icon.background, padding: clip.icon.padding } : null);
  const initialBundles = (bundles.data ?? []).filter((b) => clip && b.clipIds.includes(clip.id)).map((b) => b.id);
  const [bundleIds, setBundleIds] = useState<string[] | null>(null);
  const [who, setWho] = useState<Access | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (access.data && !who) setWho(access.data);
  }, [access.data, who]);

  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const iconId = await commitIcon(icon);
      const body = {
        name: form.name,
        url: form.url,
        slug: form.slug || undefined,
        description: form.description || null,
        fullScreen: form.fullScreen,
        isRemovable: form.isRemovable,
        iconId,
        suggestedApp: suggest.on ? { name: suggest.name, url: suggest.url, note: suggest.note || null } : null,
      };
      const saved = clip
        ? await api<ClipView>(`/admin/clips/${clip.id}`, { method: 'PATCH', body })
        : await api<ClipView>('/admin/clips', { body });
      // Bundle membership is stored on bundles; update the ones that changed.
      const target = bundleIds ?? initialBundles;
      for (const b of bundles.data ?? []) {
        const has = b.clipIds.includes(saved.id);
        const want = target.includes(b.id);
        if (has !== want) {
          await api(`/admin/bundles/${b.id}`, {
            method: 'PATCH',
            body: { clipIds: want ? [...b.clipIds, saved.id] : b.clipIds.filter((c) => c !== saved.id) },
          });
        }
      }
      if (who && !(access.data && sameSet(who.userIds, access.data.userIds) && sameSet(who.groupIds, access.data.groupIds))) {
        await api(`/admin/clips/${saved.id}/access`, { method: 'PUT', body: who });
      }
      await qc.invalidateQueries({ queryKey: ['admin'] });
      await qc.invalidateQueries({ queryKey: ['catalog'] });
      toast({ variant: 'success', message: `Saved ${saved.name}.` });
      onClose();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    await api(`/admin/clips/${clip!.id}`, { method: 'DELETE' });
    await qc.invalidateQueries({ queryKey: ['admin'] });
    toast({ variant: 'success', message: `Deleted ${clip!.name}.` });
    onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      persistent
      title={clip ? `Edit ${clip.name}` : 'New web clip'}
      className="max-w-2xl"
      actions={
        <>
          {clip && (
            <Button type="button" variant="ghost" className="mr-auto text-error" onClick={() => setConfirmDelete(true)}>
              Delete
            </Button>
          )}
          <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" form="clip-form" loading={busy}>
            Save
          </Button>
        </>
      }
    >
      <form id="clip-form" onSubmit={(e) => void submit(e)}>
        {error && <Alert variant="error" className="mb-3">{error}</Alert>}
        <div className="grid gap-x-4 sm:grid-cols-2">
          <Input label="Name" value={form.name} onChange={(e) => set('name', e.target.value)} required maxLength={80} className="w-full" hint="Shown under the icon." />
          <Input label="URL" type="url" value={form.url} onChange={(e) => set('url', e.target.value)} required className="w-full" />
          <Input
            label="Slug"
            value={form.slug}
            onChange={(e) => set('slug', e.target.value.toLowerCase())}
            placeholder={slugify(form.name || 'clip')}
            pattern="[a-z0-9][a-z0-9-]*"
            className="w-full"
            hint="Part of the payload identifier. Changing it reinstalls the clip."
          />
          <Textarea label="Description" value={form.description} onChange={(e) => set('description', e.target.value)} rows={2} maxLength={300} className="w-full" />
        </div>
        <div className="mt-2 flex flex-wrap gap-6">
          <Toggle label="Full screen" checked={form.fullScreen} onChange={(e) => set('fullScreen', e.target.checked)} />
          <Toggle label="Removable" checked={form.isRemovable} onChange={(e) => set('isRemovable', e.target.checked)} />
        </div>

        <Section
          title="Suggested app"
          hint="Offer a native app instead (e.g. Streamyfin for Jellyfin). The web clip then starts unticked; people can still add it."
        >
          <Toggle label="Suggest an App Store app" checked={suggest.on} onChange={(e) => setSuggest({ ...suggest, on: e.target.checked })} />
          {suggest.on && (
            <div className="mt-2 grid gap-x-4 sm:grid-cols-2">
              <Input label="App name" value={suggest.name} onChange={(e) => setSuggest({ ...suggest, name: e.target.value })} required maxLength={80} className="w-full" />
              <Input
                label="App Store link"
                value={suggest.url}
                onChange={(e) => setSuggest({ ...suggest, url: e.target.value })}
                required
                placeholder="https://apps.apple.com/app/id…"
                className="w-full"
              />
              <div className="sm:col-span-2">
                <Input
                  label="Note"
                  value={suggest.note}
                  onChange={(e) => setSuggest({ ...suggest, note: e.target.value })}
                  maxLength={200}
                  placeholder="Plays Jellyfin better than the web version"
                  className="w-full"
                />
              </div>
            </div>
          )}
        </Section>

        <Section title="Icon">
          <IconEditor value={icon} onChange={setIcon} />
        </Section>

        <Section title="Bundles">
          {bundles.data?.length ? (
            <ChipGroup aria-label="Bundles" options={bundles.data.map((b) => ({ value: b.id, label: b.name }))} value={bundleIds ?? initialBundles} onChange={setBundleIds} />
          ) : (
            <p className="text-sm opacity-60">No bundles yet.</p>
          )}
        </Section>

        <Section title="Visible to" hint="Direct grants. People also see it through bundles granted to them. Admins see everything.">
          {clip && !who ? <Loading size="sm" /> : <SubjectChips value={who ?? { userIds: [], groupIds: [] }} onChange={setWho} />}
        </Section>
      </form>
      <ConfirmModal open={confirmDelete} onClose={() => setConfirmDelete(false)} title={`Delete ${clip?.name}?`} confirmLabel="Delete" danger onConfirm={remove}>
        It disappears from everyone's next install. This can't be undone.
      </ConfirmModal>
    </Modal>
  );
}

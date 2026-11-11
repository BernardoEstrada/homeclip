import { Alert, Button, Input, Loading, Modal, Textarea, useToast } from '@bernardoestrada/design-system';
import { Pencil, Plus } from '@bernardoestrada/design-system/icons';
import { type BundleView, slugify } from '@homeclip/shared';
import { useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useEffect, useState } from 'react';
import { ClipIcon } from '../../components/ClipIcon';
import { ConfirmModal } from '../../components/ConfirmModal';
import { api, errorText } from '../../lib/api';
import { plural } from '../../lib/format';
import { type Access, useAccess, useBundles, useClips } from '../../lib/queries';
import { EmptyState, PageHeader, Section, sameSet, SubjectChips } from './common';

export function BundlesPage() {
  const bundles = useBundles();
  const clips = useClips();
  const [editing, setEditing] = useState<BundleView | 'new' | null>(null);
  const clipById = new Map((clips.data ?? []).map((c) => [c.id, c]));

  return (
    <div>
      <PageHeader
        title="Bundles"
        subtitle={'Sets of clips people pick from, like "media" or "storage". "All" is built in.'}
        action={
          <Button size="sm" onClick={() => setEditing('new')}>
            <Plus className="size-4" /> New bundle
          </Button>
        }
      />
      {bundles.isLoading ? (
        <Loading />
      ) : bundles.error ? (
        <Alert variant="error">{errorText(bundles.error)}</Alert>
      ) : !bundles.data?.length ? (
        <EmptyState>No bundles yet.</EmptyState>
      ) : (
        <ul className="grid gap-2 md:grid-cols-2">
          {bundles.data.map((b) => (
            <li key={b.id}>
              <button
                type="button"
                onClick={() => setEditing(b)}
                className="flex w-full flex-col gap-2 rounded-box border border-base-300 bg-base-100 p-3 text-left transition hover:border-primary/50"
              >
                <span className="flex w-full items-center gap-2">
                  <span className="flex-1 font-medium">{b.name}</span>
                  <span className="text-xs opacity-60">{plural(b.clipIds.length, 'clip')}</span>
                  <Pencil className="size-4 opacity-40" />
                </span>
                {b.description && <span className="text-sm opacity-70">{b.description}</span>}
                <span className="flex flex-wrap gap-1.5">
                  {b.clipIds.map((id) => {
                    const c = clipById.get(id);
                    return c ? <ClipIcon key={id} clip={c} size={28} /> : null;
                  })}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {editing && <BundleModal bundle={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function BundleModal({ bundle, onClose }: { bundle: BundleView | null; onClose: () => void }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const clips = useClips();
  const access = useAccess('bundles', bundle?.id ?? null);
  const [form, setForm] = useState({ name: bundle?.name ?? '', slug: bundle?.slug ?? '', description: bundle?.description ?? '' });
  const [clipIds, setClipIds] = useState<string[]>(bundle?.clipIds ?? []);
  const [who, setWho] = useState<Access | null>(bundle ? null : { userIds: [], groupIds: [] });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (access.data && !who) setWho(access.data);
  }, [access.data, who]);

  const toggle = (id: string) => setClipIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body = { name: form.name, slug: form.slug || undefined, description: form.description || null, clipIds };
      const saved = bundle
        ? await api<BundleView>(`/admin/bundles/${bundle.id}`, { method: 'PATCH', body })
        : await api<BundleView>('/admin/bundles', { body });
      if (who && !(access.data && sameSet(who.userIds, access.data.userIds) && sameSet(who.groupIds, access.data.groupIds))) {
        await api(`/admin/bundles/${saved.id}/access`, { method: 'PUT', body: who });
      }
      await qc.invalidateQueries({ queryKey: ['admin'] });
      toast({ variant: 'success', message: `Saved ${saved.name}.` });
      onClose();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    await api(`/admin/bundles/${bundle!.id}`, { method: 'DELETE' });
    await qc.invalidateQueries({ queryKey: ['admin'] });
    onClose();
  };

  return (
    <Modal
      open
      persistent
      onClose={onClose}
      title={bundle ? `Edit ${bundle.name}` : 'New bundle'}
      className="max-w-2xl"
      actions={
        <>
          {bundle && (
            <Button type="button" variant="ghost" className="mr-auto text-error" onClick={() => setConfirmDelete(true)}>
              Delete
            </Button>
          )}
          <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" form="bundle-form" loading={busy}>
            Save
          </Button>
        </>
      }
    >
      <form id="bundle-form" onSubmit={(e) => void submit(e)}>
        {error && <Alert variant="error" className="mb-3">{error}</Alert>}
        <div className="grid gap-x-4 sm:grid-cols-2">
          <Input label="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required maxLength={80} className="w-full" />
          <Input
            label="Slug"
            value={form.slug}
            onChange={(e) => setForm({ ...form, slug: e.target.value.toLowerCase() })}
            placeholder={slugify(form.name || 'bundle')}
            pattern="[a-z0-9][a-z0-9-]*"
            className="w-full"
          />
        </div>
        <Textarea label="Description" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} rows={2} maxLength={300} className="w-full" />

        <Section title={`Clips · ${clipIds.length}`}>
          {clips.data?.length ? (
            <ul className="grid max-h-72 gap-1 overflow-y-auto sm:grid-cols-2">
              {clips.data.map((c) => (
                <li key={c.id}>
                  <label className="flex cursor-pointer items-center gap-2 rounded-field p-1.5 hover:bg-base-200">
                    <input type="checkbox" className="checkbox checkbox-sm checkbox-primary" checked={clipIds.includes(c.id)} onChange={() => toggle(c.id)} />
                    <ClipIcon clip={c} size={28} />
                    <span className="truncate text-sm">{c.name}</span>
                  </label>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm opacity-60">Create clips first.</p>
          )}
        </Section>

        <Section title="Visible to" hint="Granting a bundle shows all of its clips, including ones added later.">
          {!who ? <Loading size="sm" /> : <SubjectChips value={who} onChange={setWho} />}
        </Section>
      </form>
      <ConfirmModal open={confirmDelete} onClose={() => setConfirmDelete(false)} title={`Delete ${bundle?.name}?`} confirmLabel="Delete" danger onConfirm={remove}>
        The clips stay. People who picked this bundle lose its clips on their next install.
      </ConfirmModal>
    </Modal>
  );
}

import { Alert, Badge, Button, ChipGroup, Input, Loading, Modal, Toggle, useToast } from '@bernardoestrada/design-system';
import { Copy, Download, Eye, FileCode, KeyRound, Pencil, Plus } from '@bernardoestrada/design-system/icons';
import type { AdminUser, Catalog, SubjectGrants, TempPasswordResult } from '@homeclip/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useEffect, useState } from 'react';
import { ClipIcon } from '../../components/ClipIcon';
import { ConfirmModal } from '../../components/ConfirmModal';
import { Avatar } from '../../components/Layout';
import { api, errorText } from '../../lib/api';
import { plural, timeAgo } from '../../lib/format';
import { keys, useGroups, useMe, useSubjectGrants, useUsers } from '../../lib/queries';
import { EmptyState, PageHeader, Section, sameSet } from './common';
import { GrantPicker } from './grants';

export function UsersPage() {
  const users = useUsers();
  const groups = useGroups();
  const [editing, setEditing] = useState<AdminUser | 'new' | null>(null);
  const [created, setCreated] = useState<TempPasswordResult | null>(null);
  const groupName = new Map((groups.data ?? []).map((g) => [g.id, g.name]));

  return (
    <div>
      <PageHeader
        title="Users"
        subtitle="Family members sign in to pick and install their clips."
        action={
          <Button size="sm" onClick={() => setEditing('new')}>
            <Plus className="size-4" /> New user
          </Button>
        }
      />
      {users.isLoading ? (
        <Loading />
      ) : users.error ? (
        <Alert variant="error">{errorText(users.error)}</Alert>
      ) : !users.data?.length ? (
        <EmptyState>No users.</EmptyState>
      ) : (
        <ul className="grid gap-2 md:grid-cols-2">
          {users.data.map((u) => (
            <li key={u.id}>
              <button
                type="button"
                onClick={() => setEditing(u)}
                className="flex w-full items-center gap-3 rounded-box border border-base-300 bg-base-100 p-3 text-left transition hover:border-primary/50"
              >
                <Avatar name={u.displayName} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="truncate font-medium">{u.displayName}</span>
                    {u.isAdmin && <Badge size="sm" variant="primary">admin</Badge>}
                    {u.mustChangePassword && <Badge size="sm" variant="warning">temp password</Badge>}
                  </span>
                  <span className="block truncate text-xs opacity-60">
                    @{u.username}
                    {u.groupIds.length ? ` · ${u.groupIds.map((g) => groupName.get(g)).filter(Boolean).join(', ')}` : ''}
                  </span>
                  <span className="block text-xs opacity-60">{u.lastInstallAt ? `Installed ${timeAgo(u.lastInstallAt)}` : 'Never installed'}</span>
                </span>
                <Pencil className="size-4 opacity-40" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {editing === 'new' && <CreateUserModal onClose={() => setEditing(null)} onCreated={setCreated} />}
      {editing && editing !== 'new' && <EditUserModal user={editing} onClose={() => setEditing(null)} onPassword={setCreated} />}
      <TempPasswordModal result={created} onClose={() => setCreated(null)} />
    </div>
  );
}

function CreateUserModal({ onClose, onCreated }: { onClose: () => void; onCreated: (r: TempPasswordResult) => void }) {
  const qc = useQueryClient();
  const groups = useGroups();
  const [form, setForm] = useState({ username: '', displayName: '', email: '', isAdmin: false });
  const [groupIds, setGroupIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await api<TempPasswordResult>('/admin/users', {
        body: { ...form, email: form.email || undefined, displayName: form.displayName || undefined, groupIds },
      });
      await qc.invalidateQueries({ queryKey: keys.users });
      onClose();
      onCreated(result);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      persistent
      onClose={onClose}
      title="New user"
      actions={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="user-form" loading={busy}>
            Create
          </Button>
        </>
      }
    >
      <form id="user-form" onSubmit={(e) => void submit(e)}>
        {error && <Alert variant="error" className="mb-3">{error}</Alert>}
        <Input label="Username" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value.toLowerCase() })} required autoCapitalize="none" className="w-full" />
        <Input label="Display name" value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} className="w-full" />
        <Input label="Email (for SSO)" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="w-full" hint="SSO sign-in matches users by verified email." />
        <Toggle className="mt-3" label="Admin" checked={form.isAdmin} onChange={(e) => setForm({ ...form, isAdmin: e.target.checked })} />
        {!!groups.data?.length && (
          <Section title="Groups">
            <ChipGroup aria-label="Groups" options={groups.data.map((g) => ({ value: g.id, label: g.name }))} value={groupIds} onChange={setGroupIds} />
          </Section>
        )}
      </form>
    </Modal>
  );
}

function EditUserModal({ user, onClose, onPassword }: { user: AdminUser; onClose: () => void; onPassword: (r: TempPasswordResult) => void }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const me = useMe();
  const groups = useGroups();
  const grants = useSubjectGrants('users', user.id);
  const [form, setForm] = useState({ displayName: user.displayName, email: user.email ?? '', isAdmin: user.isAdmin });
  const [groupIds, setGroupIds] = useState(user.groupIds);
  const [granted, setGranted] = useState<SubjectGrants | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<'delete' | 'reset' | null>(null);
  const [preview, setPreview] = useState<'catalog' | 'profile' | null>(null);
  const self = me.data?.id === user.id;

  useEffect(() => {
    if (grants.data && !granted) setGranted(grants.data);
  }, [grants.data, granted]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(`/admin/users/${user.id}`, {
        method: 'PATCH',
        body: { displayName: form.displayName, email: form.email || null, isAdmin: form.isAdmin, groupIds },
      });
      if (granted && grants.data && !(sameSet(granted.clipIds, grants.data.clipIds) && sameSet(granted.bundleIds, grants.data.bundleIds))) {
        await api(`/admin/users/${user.id}/grants`, { method: 'PUT', body: granted });
      }
      await qc.invalidateQueries({ queryKey: ['admin'] });
      await qc.invalidateQueries({ queryKey: keys.me });
      toast({ variant: 'success', message: `Saved ${form.displayName}.` });
      onClose();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      persistent
      onClose={onClose}
      title={user.displayName}
      className="max-w-2xl"
      actions={
        <>
          {!self && (
            <Button type="button" variant="ghost" className="mr-auto text-error" onClick={() => setConfirm('delete')}>
              Delete
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="edit-user-form" loading={busy}>
            Save
          </Button>
        </>
      }
    >
      <form id="edit-user-form" onSubmit={(e) => void submit(e)}>
        {error && <Alert variant="error" className="mb-3">{error}</Alert>}
        <p className="mb-2 text-sm opacity-70">
          @{user.username} · {user.lastInstallAt ? `installed ${timeAgo(user.lastInstallAt)}` : 'never installed'}
        </p>
        <div className="grid gap-x-4 sm:grid-cols-2">
          <Input label="Display name" value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} className="w-full" />
          <Input label="Email (for SSO)" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="w-full" />
        </div>
        <Toggle className="mt-3" label="Admin (sees every clip)" checked={form.isAdmin} disabled={self} onChange={(e) => setForm({ ...form, isAdmin: e.target.checked })} />

        <Section title="Groups">
          {groups.data?.length ? (
            <ChipGroup aria-label="Groups" options={groups.data.map((g) => ({ value: g.id, label: g.name }))} value={groupIds} onChange={setGroupIds} />
          ) : (
            <p className="text-sm opacity-60">No groups yet.</p>
          )}
        </Section>

        <Section title="Direct grants" hint="On top of what their groups get.">
          <GrantPicker value={granted} onChange={setGranted} />
        </Section>

        <Section title="Tools">
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => setPreview('catalog')}>
              <Eye className="size-4" /> What they see
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => setPreview('profile')}>
              <FileCode className="size-4" /> Preview profile
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => setConfirm('reset')}>
              <KeyRound className="size-4" /> Reset password
            </Button>
          </div>
        </Section>
      </form>

      <ConfirmModal
        open={confirm === 'delete'}
        onClose={() => setConfirm(null)}
        title={`Delete ${user.displayName}?`}
        confirmLabel="Delete"
        danger
        onConfirm={async () => {
          await api(`/admin/users/${user.id}`, { method: 'DELETE' });
          await qc.invalidateQueries({ queryKey: ['admin'] });
          onClose();
        }}
      >
        Their account and selection are removed. Clips already on their devices stay until they remove the profile.
      </ConfirmModal>
      <ConfirmModal
        open={confirm === 'reset'}
        onClose={() => setConfirm(null)}
        title="Reset password?"
        confirmLabel="Reset"
        onConfirm={async () => {
          const result = await api<TempPasswordResult>(`/admin/users/${user.id}/reset-password`, { method: 'POST' });
          await qc.invalidateQueries({ queryKey: keys.users });
          onClose();
          onPassword(result);
        }}
      >
        They get a new temporary password and are signed out everywhere.
      </ConfirmModal>
      {preview === 'catalog' && <CatalogPreview user={user} onClose={() => setPreview(null)} />}
      {preview === 'profile' && <ProfilePreview user={user} onClose={() => setPreview(null)} />}
    </Modal>
  );
}

function CatalogPreview({ user, onClose }: { user: AdminUser; onClose: () => void }) {
  const catalog = useQuery({ queryKey: keys.userCatalog(user.id), queryFn: () => api<Catalog>(`/admin/users/${user.id}/catalog`) });
  const selected = new Set(catalog.data?.selectedClipIds ?? []);
  return (
    <Modal open onClose={onClose} title={`What ${user.displayName} sees`} className="max-w-xl">
      {!catalog.data ? (
        <Loading />
      ) : (
        <>
          <p className="mb-3 text-sm opacity-70">
            Bundles: {catalog.data.bundles.map((b) => b.name).join(', ') || 'none'} · {plural(selected.size, 'clip')} in their current selection
          </p>
          <ul className="grid gap-1 sm:grid-cols-2">
            {catalog.data.clips.map((c) => (
              <li key={c.id} className={`flex items-center gap-2 ${selected.has(c.id) ? '' : 'opacity-40'}`}>
                <ClipIcon clip={c} size={28} />
                <span className="truncate text-sm">{c.name}</span>
              </li>
            ))}
          </ul>
          {!catalog.data.clips.length && <p className="text-sm opacity-60">Nothing is shared with them.</p>}
        </>
      )}
    </Modal>
  );
}

function ProfilePreview({ user, onClose }: { user: AdminUser; onClose: () => void }) {
  const xml = useQuery({
    queryKey: ['admin', 'users', user.id, 'profile'],
    queryFn: async () => {
      const res = await fetch(`/api/admin/users/${user.id}/profile`, { credentials: 'same-origin' });
      if (!res.ok) throw new Error(`Request failed (${res.status})`);
      return res.text();
    },
  });
  // Long base64 icon blobs make the XML unreadable; fold them for display.
  const shown = xml.data?.replace(/<data>\n[\s\S]*?<\/data>/g, (m) => `<data>… ${Math.round((m.length * 3) / 4 / 1024)} KB icon …</data>`);
  return (
    <Modal
      open
      onClose={onClose}
      title="Profile preview"
      className="max-w-3xl"
      actions={
        <a className="btn btn-primary" href={`/api/admin/users/${user.id}/profile?download=1`}>
          <Download className="size-4" /> Download .mobileconfig
        </a>
      }
    >
      <p className="mb-2 text-sm opacity-70">What {user.displayName}'s current selection installs. Icons are folded.</p>
      {xml.error ? (
        <Alert variant="error">{errorText(xml.error)}</Alert>
      ) : !shown ? (
        <Loading />
      ) : (
        <pre className="max-h-[60vh] overflow-auto rounded-box bg-base-200 p-3 text-xs leading-relaxed">{shown}</pre>
      )}
    </Modal>
  );
}

function TempPasswordModal({ result, onClose }: { result: TempPasswordResult | null; onClose: () => void }) {
  const { toast } = useToast();
  if (!result) return null;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(result.temporaryPassword);
      toast({ variant: 'success', message: 'Copied.' });
    } catch {
      toast({ variant: 'error', message: 'Copy failed. Select the password instead.' });
    }
  };
  return (
    <Modal open onClose={onClose} title="Temporary password" actions={<Button onClick={onClose}>Done</Button>}>
      <p className="text-sm">
        Give this to <b>{result.user.displayName}</b> (@{result.user.username}). They choose their own password on first sign-in. It isn't shown again.
      </p>
      <div className="mt-3 flex items-center gap-2">
        <code className="flex-1 rounded-field bg-base-200 px-3 py-2 font-mono text-sm select-all">{result.temporaryPassword}</code>
        <Button variant="outline" size="sm" onClick={() => void copy()} aria-label="Copy password">
          <Copy className="size-4" />
        </Button>
      </div>
    </Modal>
  );
}

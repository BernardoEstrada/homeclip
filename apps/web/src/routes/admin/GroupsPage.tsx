import { Alert, Button, ChipGroup, Input, Loading, Modal, useToast } from '@bernardoestrada/design-system';
import { Pencil, Plus } from '@bernardoestrada/design-system/icons';
import { groupSlug, type GroupView, type SubjectGrants } from '@homeclip/shared';
import { useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useEffect, useState } from 'react';
import { ConfirmModal } from '../../components/ConfirmModal';
import { Avatar } from '../../components/Layout';
import { api, errorText } from '../../lib/api';
import { plural } from '../../lib/format';
import { useGroups, useMeta, useSubjectGrants, useUsers } from '../../lib/queries';
import { EmptyState, PageHeader, Section, sameSet } from './common';
import { GrantPicker } from './grants';

export function GroupsPage() {
  const groups = useGroups();
  const users = useUsers();
  const [editing, setEditing] = useState<GroupView | 'new' | null>(null);
  const userById = new Map((users.data ?? []).map((u) => [u.id, u]));

  return (
    <div>
      <PageHeader
        title="Groups"
        subtitle="Share bundles and clips with several people at once."
        action={
          <Button size="sm" onClick={() => setEditing('new')}>
            <Plus className="size-4" /> New group
          </Button>
        }
      />
      {groups.isLoading ? (
        <Loading />
      ) : groups.error ? (
        <Alert variant="error">{errorText(groups.error)}</Alert>
      ) : !groups.data?.length ? (
        <EmptyState>No groups yet. Try "family" or "kids".</EmptyState>
      ) : (
        <ul className="grid gap-2 md:grid-cols-2">
          {groups.data.map((g) => (
            <li key={g.id}>
              <button
                type="button"
                onClick={() => setEditing(g)}
                className="flex w-full items-center gap-3 rounded-box border border-base-300 bg-base-100 p-3 text-left transition hover:border-primary/50"
              >
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{g.name}</span>
                  <span className="text-xs opacity-60">{plural(g.userIds.length, 'member')}</span>
                </span>
                <span className="flex -space-x-2">
                  {g.userIds.slice(0, 5).map((id) => {
                    const u = userById.get(id);
                    return u ? <Avatar key={id} name={u.displayName} size="xs" /> : null;
                  })}
                </span>
                <Pencil className="size-4 opacity-40" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {editing && <GroupModal group={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function GroupModal({ group, onClose }: { group: GroupView | null; onClose: () => void }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const users = useUsers();
  const meta = useMeta();
  const grants = useSubjectGrants('groups', group?.id ?? null);
  const [name, setName] = useState(group?.name ?? '');
  const [userIds, setUserIds] = useState(group?.userIds ?? []);
  const [granted, setGranted] = useState<SubjectGrants | null>(group ? null : { clipIds: [], bundleIds: [] });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (grants.data && !granted) setGranted(grants.data);
  }, [grants.data, granted]);

  const slug = groupSlug(name);
  const ssoHint = meta.data?.oidc.enabled && slug ? `Members of the ${meta.data.oidc.label} group "${slug}" join when they sign in.` : undefined;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const saved = group
        ? await api<GroupView>(`/admin/groups/${group.id}`, { method: 'PATCH', body: { name, userIds } })
        : await api<GroupView>('/admin/groups', { body: { name, userIds } });
      const before = grants.data ?? { clipIds: [], bundleIds: [] };
      if (granted && !(sameSet(granted.clipIds, before.clipIds) && sameSet(granted.bundleIds, before.bundleIds))) {
        await api(`/admin/groups/${saved.id}/grants`, { method: 'PUT', body: granted });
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

  return (
    <Modal
      open
      persistent
      onClose={onClose}
      title={group ? `Edit ${group.name}` : 'New group'}
      className="max-w-2xl"
      actions={
        <>
          {group && (
            <Button type="button" variant="ghost" className="mr-auto text-error" onClick={() => setConfirmDelete(true)}>
              Delete
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="group-form" loading={busy}>
            Save
          </Button>
        </>
      }
    >
      <form id="group-form" onSubmit={(e) => void submit(e)}>
        {error && <Alert variant="error" className="mb-3">{error}</Alert>}
        <Input label="Name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} className="w-full" hint={ssoHint} />
        <Section title="Members">
          {users.data?.length ? (
            <ChipGroup aria-label="Members" variant="secondary" options={users.data.map((u) => ({ value: u.id, label: u.displayName }))} value={userIds} onChange={setUserIds} />
          ) : (
            <Loading size="sm" />
          )}
        </Section>
        <Section title="Can see" hint="Members see these bundles (all their clips) and clips.">
          <GrantPicker value={granted} onChange={setGranted} />
        </Section>
      </form>
      <ConfirmModal
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title={`Delete ${group?.name}?`}
        confirmLabel="Delete"
        danger
        onConfirm={async () => {
          await api(`/admin/groups/${group!.id}`, { method: 'DELETE' });
          await qc.invalidateQueries({ queryKey: ['admin'] });
          onClose();
        }}
      >
        Members keep their accounts but lose what this group shared with them.
      </ConfirmModal>
    </Modal>
  );
}

import { ChipGroup } from '@bernardoestrada/design-system';
import { UserRound, UsersRound } from '@bernardoestrada/design-system/icons';
import type { ReactNode } from 'react';
import { useGroups, useUsers } from '../../lib/queries';

export function PageHeader({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-xl font-bold tracking-tight">{title}</h1>
        {subtitle && <p className="text-sm opacity-70">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="mt-5">
      <h3 className="text-sm font-semibold">{title}</h3>
      {hint && <p className="mb-2 text-xs opacity-60">{hint}</p>}
      <div className={hint ? '' : 'mt-2'}>{children}</div>
    </section>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return <p className="rounded-box border border-dashed border-base-300 bg-base-100 p-8 text-center opacity-70">{children}</p>;
}

/** Pick groups and users (the subjects a clip or bundle is granted to). */
export function SubjectChips({
  value,
  onChange,
}: {
  value: { userIds: string[]; groupIds: string[] };
  onChange: (v: { userIds: string[]; groupIds: string[] }) => void;
}) {
  const groups = useGroups();
  const users = useUsers();
  const people = (users.data ?? []).filter((u) => !u.isAdmin);
  return (
    <div className="flex flex-col gap-2">
      {!!groups.data?.length && (
        <ChipGroup
          aria-label="Groups"
          options={groups.data.map((g) => ({ value: g.id, label: g.name, icon: <UsersRound className="size-3.5" /> }))}
          value={value.groupIds}
          onChange={(groupIds) => onChange({ ...value, groupIds })}
        />
      )}
      {!!people.length && (
        <ChipGroup
          aria-label="Users"
          variant="secondary"
          options={people.map((u) => ({ value: u.id, label: u.displayName, icon: <UserRound className="size-3.5" /> }))}
          value={value.userIds}
          onChange={(userIds) => onChange({ ...value, userIds })}
        />
      )}
      {!groups.data?.length && !people.length && <p className="text-sm opacity-60">No groups or (non-admin) users yet.</p>}
    </div>
  );
}

export const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x));

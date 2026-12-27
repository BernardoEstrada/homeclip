import { Alert, Button, Input, ThemePicker, useToast } from '@bernardoestrada/design-system';
import { KeyRound } from '@bernardoestrada/design-system/icons';
import type { Me } from '@homeclip/shared';
import { useQueryClient } from '@tanstack/react-query';
import { type FormEvent, type ReactNode, useState } from 'react';
import { Link } from 'react-router';
import { api, errorText } from '../lib/api';
import { keys, useMe, useMeta } from '../lib/queries';
import { useTheme } from '../lib/theme';

function Card({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <section className="card border border-base-300 bg-base-100">
      <div className="card-body gap-3">
        <div>
          <h2 className="font-semibold">{title}</h2>
          {subtitle && <p className="text-sm opacity-70">{subtitle}</p>}
        </div>
        {children}
      </div>
    </section>
  );
}

/** Your own account: name, email, password and the app theme. */
export function SettingsPage() {
  const me = useMe();
  const meta = useMeta();
  const theme = useTheme();
  const qc = useQueryClient();
  const { toast } = useToast();
  const [form, setForm] = useState({ displayName: me.data?.displayName ?? '', email: me.data?.email ?? '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!me.data) return null;

  const dirty = form.displayName !== me.data.displayName || form.email !== (me.data.email ?? '');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const updated = await api<Me>('/auth/profile', { method: 'PATCH', body: { displayName: form.displayName, email: form.email || null } });
      qc.setQueryData(keys.me, updated);
      toast({ variant: 'success', message: 'Profile saved.' });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const ssoNote =
    meta.data?.oidc.enabled && me.data.email && !me.data.emailVerified
      ? `${meta.data.oidc.label} sign-in won't use this email until an admin confirms it.`
      : undefined;

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <h1 className="text-2xl font-bold tracking-tight">Settings</h1>

      <Card title="Profile" subtitle={`Signed in as @${me.data.username}.`}>
        <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-1">
          {error && <Alert variant="error">{error}</Alert>}
          <Input label="Display name" value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} required maxLength={80} className="w-full" hint="Shown in the app and in your profile's name on iOS." />
          <Input label="Email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="w-full" hint={ssoNote} />
          <div className="mt-2 flex justify-end">
            <Button type="submit" loading={busy} disabled={!dirty}>
              Save
            </Button>
          </div>
        </form>
      </Card>

      <Card title="Password">
        <div>
          <Link to="/change-password" className="btn btn-outline btn-sm">
            <KeyRound className="size-4" /> {me.data.hasPassword ? 'Change password' : 'Set a password'}
          </Link>
        </div>
      </Card>

      <Card title="Theme" subtitle="Saved in this browser.">
        <ThemePicker family={theme.family ?? 'navigator'} appearance={theme.appearance} onFamilyChange={theme.setFamily} onAppearanceChange={theme.setAppearance} />
      </Card>
    </div>
  );
}

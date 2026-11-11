import { Alert, Button, Input, Loading, Textarea, useToast } from '@bernardoestrada/design-system';
import { DEFAULT_SETTINGS, type Settings } from '@homeclip/shared';
import { useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useEffect, useState } from 'react';
import { api, errorText } from '../../lib/api';
import { keys, useSettings } from '../../lib/queries';
import { PageHeader } from './common';

export function SettingsPage() {
  const settings = useSettings();
  const qc = useQueryClient();
  const { toast } = useToast();
  const [form, setForm] = useState<Settings | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (settings.data && !form) setForm(settings.data);
  }, [settings.data, form]);

  if (!form) return settings.error ? <Alert variant="error">{errorText(settings.error)}</Alert> : <Loading />;
  const set = (k: keyof Settings) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const saved = await api<Settings>('/admin/settings', { method: 'PUT', body: form });
      qc.setQueryData(keys.settings, saved);
      setForm(saved);
      toast({ variant: 'success', message: 'Settings saved. Everyone sees an update on their next visit.' });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-xl">
      <PageHeader title="Profile settings" subtitle="Text that appears in the profile on iOS." />
      <form onSubmit={(e) => void submit(e)} className="card border border-base-300 bg-base-100">
        <div className="card-body gap-1">
          {error && <Alert variant="error">{error}</Alert>}
          <Input label="Organization" value={form.organization} onChange={set('organization')} required className="w-full" />
          <Input
            label="Profile name"
            value={form.profileName}
            onChange={set('profileName')}
            required
            className="w-full"
            hint="{name} = the user's display name, {username} = their username."
          />
          <Textarea label="Profile description" value={form.profileDescription} onChange={set('profileDescription')} rows={2} className="w-full" />
          <Textarea label="Consent text" value={form.consentText} onChange={set('consentText')} rows={2} className="w-full" hint="Shown before installing. Leave empty for none." />
          <Input
            label="Identifier prefix"
            value={form.identifierPrefix}
            onChange={set('identifierPrefix')}
            required
            className="w-full font-mono"
            hint="Reverse-DNS. Changing it makes the next install a new profile, so people should remove the old one."
          />
          <div className="mt-3 flex justify-between gap-2">
            <Button type="button" variant="ghost" onClick={() => setForm({ ...DEFAULT_SETTINGS })}>
              Restore defaults
            </Button>
            <Button type="submit" loading={busy}>
              Save
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
}

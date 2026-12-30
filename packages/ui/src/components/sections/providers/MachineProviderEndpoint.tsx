import React from 'react';
import { z } from 'zod';
import { SettingsStackedField } from '@/components/sections/shared/SettingsSection';
import { BusyButton } from '@/components/sections/BusyButton';
import { DisclosureSummary } from '@/components/ui/disclosure-summary';
import { Input } from '@/components/ui/input';
import { useI18n } from '@/lib/i18n';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { generateUuid } from '@/lib/uuid';

export function MachineProviderEndpoint({ providerId, version, directory, onSaved }: {
  providerId: string; version: string; directory: string; onSaved: () => void;
}) {
  const { t } = useI18n();
  const [url, setUrl] = React.useState('');
  const [key, setKey] = React.useState('');
  const [copyId, setCopyId] = React.useState('');
  const [result, setResult] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [attempt] = React.useState(generateUuid);
  const lifetime = React.useRef<AbortController | null>(null);
  const mount = React.useCallback(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    return () => controller.abort();
  }, []);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const signal = lifetime.current?.signal;
    if (busy || !signal || signal.aborted) return;
    setBusy(true);
    try {
      const response = await runtimeFetch('/api/provider/edit-connection/machine', {
        directory, method: 'POST', signal, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ providerID: providerId, version, attempt, baseURL: url, key, copyID: copyId || undefined }),
      });
      if (signal.aborted) return;
      if (response.ok) { onSaved(); return; }
      const error = z.object({ code: z.string() }).safeParse(await response.json());
      if (!signal.aborted) {
        const code = error.data?.code ?? 'failed';
        setResult(code);
        if (code === 'conflict') setCopyId(`${providerId}-new`);
      }
    } catch {
      if (!signal.aborted) setResult('failed');
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  };
  return <details>
    <DisclosureSummary>{t('settings.providers.endpoint.replace')}</DisclosureSummary>
    <form ref={mount} onSubmit={submit} className="space-y-3">
      <p>{t('settings.providers.endpoint.warning')}</p>
      <SettingsStackedField label={t('settings.providers.page.custom.field.baseURL.label')}>
        <Input type="url" required disabled={busy} value={url} onChange={(e) => { setUrl(e.target.value); setKey(''); setResult(''); setCopyId(''); }} />
      </SettingsStackedField>
      <SettingsStackedField label={t('settings.providers.page.custom.field.apiKey.label')}>
        <Input type="password" required autoComplete="new-password" disabled={busy} value={key} onChange={(e) => setKey(e.target.value)} />
      </SettingsStackedField>
      {(result === 'conflict' || copyId) && <>
        <p>{t('settings.providers.endpoint.conflict')}</p>
        <SettingsStackedField label={t('settings.providers.page.custom.field.providerID.label')}>
          <Input required disabled={busy} value={copyId} onChange={(e) => setCopyId(e.target.value)} />
        </SettingsStackedField>
      </>}
      {result && result !== 'conflict' && <p role="alert">{t(result === 'interrupted' ? 'settings.providers.endpoint.interrupted'
        : result === 'disconnected' ? 'settings.providers.page.custom.authFailure.keyAfterConfig' : 'settings.providers.page.toast.customProviderSaveFailed')}</p>}
      <BusyButton size="sm" type="submit" busy={busy} pending={busy} disabled={!url || !key || copyId === providerId}>
        {t(copyId ? 'settings.providers.endpoint.copy' : 'settings.providers.endpoint.replace')}
      </BusyButton>
    </form>
  </details>;
}

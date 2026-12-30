import React from 'react';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useI18n } from '@/lib/i18n';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { SettingsSection } from '../shared/SettingsSection';
import { modelDiscoveryErrorSchema, modelDiscoveryResponseSchema, type DiscoveredModel } from './discovered-model';

export function MachineProviderDiscovery({ providerId, directory }: { providerId: string; directory: string }) {
  const { t } = useI18n();
  const [url, setUrl] = React.useState('');
  const [key, setKey] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const [models, setModels] = React.useState<DiscoveredModel[] | null>(null);
  const request = React.useRef<AbortController | null>(null);
  const formRef = React.useCallback(() => () => request.current?.abort(), []);

  const discover = async (event: React.FormEvent) => {
    event.preventDefault();
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError('');
    setModels(null);
    try {
      const response = await runtimeFetch('/api/provider/discover-models/machine', {
        directory, method: 'POST', signal: controller.signal, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ providerID: providerId, baseURL: url.trim(), apiKey: key.trim(), enrich: false }),
      });
      const result: unknown = await response.json();
      if (!response.ok) throw new Error(modelDiscoveryErrorSchema.safeParse(result).data?.error ?? t('settings.providers.page.custom.discovery.failed'));
      if (!controller.signal.aborted) {
        setModels(modelDiscoveryResponseSchema.parse(result).models);
        setKey('');
      }
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : t('settings.providers.page.custom.discovery.failed'));
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  };
  return <SettingsSection title={t('settings.providers.page.custom.discovery.fetch')} settingsItem="providers.models">
    <form ref={formRef} onSubmit={discover} className="space-y-2">
      <label className="block">{t('settings.providers.page.custom.field.baseURL.label')}
        <Input type="url" required value={url} disabled={busy} onChange={(event) => { setUrl(event.target.value); setModels(null); setError(''); }} />
      </label>
      <label className="block">{t('settings.providers.page.custom.field.apiKey.label')}
        <Input type="password" autoComplete="off" value={key} disabled={busy} onChange={(event) => setKey(event.target.value)} />
      </label>
      <Button type="submit" size="sm" variant="outline" disabled={busy || !url.trim()} aria-busy={busy}>
        <ButtonFeedback state={busy ? 'pending' : null}>{t('settings.providers.page.custom.discovery.fetch')}</ButtonFeedback>
      </Button>
    </form>
    {error && <p role="alert" className="typography-meta text-[var(--status-error)]">{error}</p>}
    {models && (models.length ? <ul aria-label={t('settings.providers.page.custom.discovery.review')} className="typography-meta">
      {models.map((model) => <li key={model.id}>{model.id}</li>)}
    </ul> : <p className="typography-meta">{t('settings.providers.page.models.none')}</p>)}
  </SettingsSection>;
}

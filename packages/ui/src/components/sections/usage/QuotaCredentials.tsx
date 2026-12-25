import React from 'react';
import { BusyButton } from '@/components/sections/BusyButton';
import { Input } from '@/components/ui/input';
import { toast } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import { runtimeFetch } from '@/lib/runtime-fetch';

type QuotaCredentialProviderId = 'exe-dev' | 'cursor' | 'zenmux';

type Status = { configured: boolean; secretMasked?: string };
type CredentialPayload = {
  usageToken?: string;
  accessToken?: string;
  refreshToken?: string;
  platformApiKey?: string;
};
type CredentialAction = 'save' | 'validate' | 'import' | 'delete';
const ACTIONS = {
  save: { method: 'PUT', path: '', done: 'saved', failed: 'validateFailed' },
  validate: { method: 'POST', path: '/validate', done: 'valid', failed: 'validateFailed' },
  import: { method: 'POST', path: '/import', done: 'saved', failed: 'validateFailed' },
  delete: { method: 'DELETE', path: '', done: 'deleted', failed: 'deleteFailed' },
} as const satisfies Record<CredentialAction, { method: string; path: string; done: string; failed: string }>;
const EXE_DEV_TOKEN_COMMAND = `ssh exe.dev "ssh-key generate-api-key --label=openchamber --exp=30d --cmds='billing credits usage'"`;

export const QuotaCredentials: React.FC<{ providerId: QuotaCredentialProviderId; providerName: string }> = ({ providerId, providerName }) => {
  const { t } = useI18n();
  const [status, setStatus] = React.useState<Status | null>(null);
  const [values, setValues] = React.useState<CredentialPayload>({});
  const [busy, setBusy] = React.useState(false);
  const [shownProviderId, setShownProviderId] = React.useState(providerId);
  if (shownProviderId !== providerId) {
    setShownProviderId(providerId);
    setStatus(null);
    setValues({});
  }
  const route = `/api/quota/credentials/${providerId}`;
  const shownRoute = React.useRef(route);
  const savedCount = React.useRef(0);
  React.useEffect(() => {
    shownRoute.current = route;
    const savedBefore = savedCount.current;
    let current = true;
    void runtimeFetch(route).then(async (response) => {
      if (!response.ok) throw new Error();
      const next: Status = await response.json();
      if (current && savedCount.current === savedBefore) setStatus(next);
    }).catch(() => { if (current) setStatus({ configured: false }); });
    return () => { current = false; };
  }, [route]);
  const request = async (action: CredentialAction, body?: CredentialPayload) => {
    const { method, path, done, failed } = ACTIONS[action];
    const submitted = values;
    setBusy(true);
    try {
      const response = await runtimeFetch(`${route}${path}`, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.error);
      savedCount.current += 1;
      if (shownRoute.current === route) {
        if (payload?.configured !== undefined) setStatus(payload);
        setValues((current) => (current === submitted ? {} : current));
      }
      toast.success(t(`settings.providers.page.quotaCredentials.${done}`, { provider: providerName }));
    } catch (error) { toast.error(error instanceof Error && error.message ? error.message : t(`settings.providers.page.quotaCredentials.${failed}`, { provider: providerName })); }
    finally { setBusy(false); }
  };
  const field = (name: keyof CredentialPayload, label: string, placeholder: string) => <label className="block typography-ui-label text-foreground">{label}<Input className="mt-1 font-mono text-xs" inputSize="compact" type="password" autoComplete="off" value={values[name] ?? ''} onChange={(event) => setValues((current) => ({ ...current, [name]: event.target.value }))} placeholder={status?.secretMasked ?? placeholder} /></label>;
  return <div data-settings-item={`usage.${providerId}-credentials`} className="mb-8">
    <div className="mb-1 px-1"><h3 className="typography-ui-header font-medium text-foreground">{providerName}</h3></div>
    <section className="space-y-3 px-2 pb-2 pt-0">
      {providerId === 'exe-dev' && <div className="space-y-1.5">
        <p className="typography-meta text-muted-foreground">{t('settings.providers.page.quotaCredentials.exeDevTokenInstructions')}</p>
        <code className="typography-code block whitespace-pre-wrap break-all rounded bg-muted/50 px-2 py-1.5 text-xs text-foreground">{EXE_DEV_TOKEN_COMMAND}</code>
      </div>}
      {providerId === 'zenmux' && (
        <p className="typography-meta text-muted-foreground">{t('settings.providers.page.quotaCredentials.zenmuxInstructions')}</p>
      )}
      {providerId === 'exe-dev' && field('usageToken', t('settings.providers.page.quotaCredentials.usageToken'), t('settings.providers.page.quotaCredentials.tokenPlaceholder'))}
      {providerId === 'zenmux' && field('platformApiKey', t('settings.providers.page.quotaCredentials.platformApiKey'), t('settings.providers.page.quotaCredentials.tokenPlaceholder'))}
      {providerId === 'cursor' && field('accessToken', t('settings.providers.page.quotaCredentials.accessToken'), t('settings.providers.page.quotaCredentials.tokenPlaceholder'))}
      {providerId === 'cursor' && field('refreshToken', t('settings.providers.page.quotaCredentials.refreshToken'), t('settings.providers.page.quotaCredentials.tokenPlaceholder'))}
      <div className="flex flex-wrap gap-2">
        <BusyButton size="sm" busy={busy} onClick={() => request('save', values)}>{status?.configured ? t('settings.providers.page.openCodeGo.replace') : t('settings.providers.page.openCodeGo.save')}</BusyButton>
        {status?.configured && <BusyButton variant="outline" size="sm" busy={busy} onClick={() => request('validate')}>{t('settings.providers.page.openCodeGo.validate')}</BusyButton>}
        {providerId === 'cursor' && <BusyButton variant="outline" size="sm" busy={busy} onClick={() => request('import')}>{t('settings.providers.page.actions.connect')}</BusyButton>}
        {status?.configured && <BusyButton variant="destructive" size="sm" busy={busy} onClick={() => request('delete')}>{t('settings.providers.page.openCodeGo.delete')}</BusyButton>}
      </div>
    </section>
  </div>;
};

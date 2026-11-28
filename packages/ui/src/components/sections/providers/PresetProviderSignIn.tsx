import React from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import type { I18nKey } from '@/lib/i18n';
import { connectProviderKey, storeKeyAfterConfigWrite } from './provider-key-writes';
import { requestVexonCode, verifyVexonCode } from './vexon-sign-in';

const GROUP_LABELS = {
  'vexon-codex': 'Codex',
  'vexon-deepseek': 'DeepSeek',
  'vexon-anthropic': 'Anthropic',
} satisfies Record<string, string>;

const FAILURE_KEYS = {
  email_invalid: 'settings.providers.presets.signIn.emailInvalid',
  code_invalid: 'settings.providers.presets.signIn.codeInvalid',
  invalid_code: 'settings.providers.presets.signIn.codeRejected',
  gateway_unavailable: 'settings.providers.presets.signIn.unavailable',
  gateway_unreachable: 'settings.providers.presets.signIn.unreachable',
} satisfies Record<string, I18nKey>;

const labelOf = (providerID: string) => Object.entries(GROUP_LABELS).find(([id]) => id === providerID)?.[1] ?? providerID;

const failureKeyOf = (code: string) => Object.entries(FAILURE_KEYS).find(([name]) => name === code)?.[1] ?? null;

interface PresetProviderSignInProps {
  providerId: string;
  directory: string | null;
  onConnected: () => void;
}

const PresetProviderSignIn: React.FC<PresetProviderSignInProps> = ({ providerId, directory, onConnected }) => {
  const { t } = useI18n();
  const [step, setStep] = React.useState<'email' | 'code'>('email');
  const [email, setEmail] = React.useState('');
  const [code, setCode] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);

  const describe = (error: Error) => {
    if (error.name === 'too_many_requests' && error.cause !== null) {
      return t('settings.providers.presets.signIn.tooManyRequests', { seconds: Number(error.cause) });
    }
    return t(failureKeyOf(error.name) ?? 'settings.providers.presets.signIn.failed');
  };

  const submitEmail = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      await requestVexonCode(email);
      setStep('code');
    } catch (error) {
      setMessage(describe(error instanceof Error ? error : new Error(String(error))));
    } finally {
      setBusy(false);
    }
  };

  const submitCode = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const answer = await verifyVexonCode(email, code);
      let pending = answer.failed.map((entry) => labelOf(entry.providerID));
      let connectedMine = false;
      for (const provider of answer.providers) {
        try {
          await storeKeyAfterConfigWrite(() => connectProviderKey(directory, { integrationID: provider.providerID, key: provider.key }));
          if (provider.providerID === providerId) connectedMine = true;
        } catch {
          pending = [...pending, labelOf(provider.providerID)];
        }
      }
      if (!connectedMine) {
        setMessage(t('settings.providers.presets.signIn.groupFailed', { provider: labelOf(providerId) }));
        return;
      }
      onConnected();
      setStep('email');
      setCode('');
      toast.success(pending.length === 0
        ? t('settings.providers.presets.signIn.done')
        : t('settings.providers.presets.signIn.partial', { failed: pending.join(', ') }));
    } catch (error) {
      setMessage(describe(error instanceof Error ? error : new Error(String(error))));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2 rounded-lg border border-[var(--interactive-border)] p-3">
      <p className="typography-settings-description text-muted-foreground">{t('settings.providers.presets.signIn.description')}</p>
      {step === 'email' ? (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => void submitEmail(event)}>
          <label className="min-w-0 flex-1 space-y-1">
            <span className="typography-meta text-muted-foreground">{t('settings.providers.presets.signIn.emailLabel')}</span>
            <Input
              type="email"
              value={email}
              placeholder={t('settings.providers.presets.signIn.emailPlaceholder')}
              onChange={(event) => setEmail(event.target.value)}
            />
          </label>
          <Button type="submit" variant="outline" disabled={busy || !email.trim()}>
            {busy ? t('settings.providers.presets.signIn.sending') : t('settings.providers.presets.signIn.sendCode')}
          </Button>
        </form>
      ) : (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => void submitCode(event)}>
          <label className="min-w-0 flex-1 space-y-1">
            <span className="typography-meta text-muted-foreground">{t('settings.providers.presets.signIn.codeLabel')}</span>
            <Input
              inputMode="numeric"
              value={code}
              maxLength={6}
              placeholder="123456"
              onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))}
            />
          </label>
          <Button type="submit" variant="outline" disabled={busy || code.length !== 6}>
            {busy ? t('settings.providers.presets.signIn.verifying') : t('settings.providers.presets.signIn.verify')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            disabled={busy}
            onClick={() => { setStep('email'); setCode(''); setMessage(null); }}
          >
            {t('settings.providers.presets.signIn.changeEmail')}
          </Button>
        </form>
      )}
      {step === 'code' ? (
        <p className="typography-meta text-muted-foreground">{t('settings.providers.presets.signIn.codeSent', { email })}</p>
      ) : null}
      {message ? <p className="typography-meta text-[var(--status-error)]">{message}</p> : null}
    </div>
  );
};

const VEXON_PRESETS_SHOWN = new Set(Object.keys(GROUP_LABELS));

export const VexonPresetSignIn: React.FC<PresetProviderSignInProps> = ({ providerId, directory, onConnected }) =>
  VEXON_PRESETS_SHOWN.has(providerId) ? <PresetProviderSignIn providerId={providerId} directory={directory} onConnected={onConnected} /> : null;

import React from 'react';
import { SettingsFieldRow, SettingsSection } from '@/components/sections/shared/SettingsSection';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useOutboundProxySetting } from '@/hooks/useOutboundProxySetting';
import { useI18n } from '@/lib/i18n';

function isProxyUrl(value: string): boolean {
  if (value === '') return true;
  if (!/^https?:\/\/[^/@?#\\\s]+\/?$/i.test(value)) return false;
  return URL.canParse(value);
}

export const OutboundProxySettings: React.FC = () => {
  const { t } = useI18n();
  const { saved, draft, setDraft, loadFailed, saving, save } = useOutboundProxySetting();
  const inputId = React.useId();
  const statusId = React.useId();
  const [invalid, setInvalid] = React.useState(false);
  const [saveFailed, setSaveFailed] = React.useState(false);
  const value = draft.trim();

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (saved === null || saving || value === saved) return;
    if (!isProxyUrl(value)) {
      setInvalid(true);
      return;
    }
    setSaveFailed(false);
    void save(value).then((ok) => setSaveFailed(!ok), () => setSaveFailed(true));
  };

  const label = t('settings.outboundProxy.title');
  return (
    <SettingsSection title={label}>
      <form noValidate onSubmit={submit}>
        <SettingsFieldRow
          label={<label htmlFor={inputId}>{t('settings.outboundProxy.url')}</label>}
          info={t('settings.outboundProxy.help')}
          settingsItem="general.outbound-proxy"
        >
          <Input
            id={inputId}
            type="url"
            dir="ltr"
            autoComplete="off"
            spellCheck={false}
            maxLength={2048}
            className="w-full max-w-64"
            placeholder="http://127.0.0.1:7890"
            value={draft}
            disabled={saved === null || saving}
            aria-invalid={invalid}
            aria-describedby={invalid || saveFailed ? statusId : undefined}
            onChange={(event) => {
              setDraft(event.target.value);
              setInvalid(false);
              setSaveFailed(false);
            }}
          />
          <Button type="submit" disabled={saved === null || saving || value === saved} aria-busy={saving}>
            <ButtonFeedback state={saving ? 'pending' : null}>{t('settings.outboundProxy.save')}</ButtonFeedback>
          </Button>
        </SettingsFieldRow>
        <p id={statusId} role="status" aria-live={saveFailed && !invalid ? 'off' : undefined} className="min-h-5 typography-meta text-muted-foreground">
          {invalid
            ? t('settings.outboundProxy.invalid')
            : saveFailed
              ? t('settings.outboundProxy.saveFailed')
              : loadFailed ? t('settings.outboundProxy.loadFailed') : null}
        </p>
      </form>
    </SettingsSection>
  );
};

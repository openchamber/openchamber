import React from 'react';

import { SettingsGroupTitle, SETTINGS_HELPER_CLASS } from '@/components/sections/shared/SettingsSection';
import { Button } from '@/components/ui/button';
import { BusyDots } from '@/components/ui/busy-dots';
import { Input } from '@/components/ui/input';
import type { AccountKeys } from '@/lib/account/storage';
import { useI18n } from '@/lib/i18n';

type T = ReturnType<typeof useI18n>['t'];

const endedMessage = (t: T, reason: AccountKeys['enrolmentEnded']) => {
  switch (reason) {
    case 'denied': return t('settings.account.storage.join.denied');
    case 'expired': return t('settings.account.storage.join.expired');
    case 'failed': return t('settings.account.storage.join.failed');
    case 'gone': return t('settings.account.storage.join.gone');
    default: return null;
  }
};

export const EnrolmentCodePanel: React.FC<{ code: string; expiresAt: number; busy: boolean; onCancel: () => void }> = ({ code, expiresAt, busy, onCancel }) => {
  const { t, locale } = useI18n();
  const time = new Date(expiresAt).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  return (
    <div className="oc-tile-inset space-y-3 rounded-md p-3">
      <div className="space-y-1">
        <SettingsGroupTitle>{t('settings.account.storage.code.title')}</SettingsGroupTitle>
        <p className="typography-meta text-muted-foreground">{t('settings.account.storage.code.description')}</p>
      </div>
      <code className="inline-block select-all rounded-md border border-[var(--interactive-border)] bg-[var(--surface-elevated)] px-3 py-1.5 font-mono text-xl tracking-widest text-foreground">
        {code}
      </code>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="typography-micro text-muted-foreground">
          {t('settings.account.storage.code.waiting')}<BusyDots /> {t('settings.account.storage.code.expires', { time })}
        </span>
        <Button size="sm" variant="ghost" disabled={busy} onClick={onCancel}>{t('settings.common.actions.cancel')}</Button>
      </div>
    </div>
  );
};

export const JoinStorage: React.FC<{
  keys: AccountKeys;
  busy: boolean;
  onStartEnrolment: () => void;
  onRestore: (kit: string) => Promise<boolean>;
}> = ({ keys, busy, onStartEnrolment, onRestore }) => {
  const { t } = useI18n();
  const [withKit, setWithKit] = React.useState(false);
  const [kit, setKit] = React.useState('');
  const kitId = React.useId();
  const ended = endedMessage(t, keys.enrolmentEnded);

  return (
    <div className="space-y-3">
      <p className="typography-ui-label text-foreground">{t('settings.account.storage.join.description')}</p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={busy} onClick={onStartEnrolment}>{t('settings.account.storage.join.withCode')}</Button>
        <Button size="sm" variant="outline" aria-pressed={withKit} disabled={busy} onClick={() => setWithKit((value) => !value)}>
          {t('settings.account.storage.join.withKit')}
        </Button>
      </div>
      {withKit ? (
        <form
          className="space-y-1"
          onSubmit={(event) => {
            event.preventDefault();
            void onRestore(kit.trim()).then((done) => { if (done) setKit(''); });
          }}
        >
          <label htmlFor={kitId} className="typography-meta text-muted-foreground">{t('settings.account.storage.join.kitLabel')}</label>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              id={kitId}
              value={kit}
              onChange={(event) => setKit(event.target.value)}
              placeholder={t('settings.account.storage.join.kitPlaceholder')}
              autoComplete="off"
              spellCheck={false}
              className="w-[min(26rem,100%)] font-mono uppercase"
            />
            <Button size="sm" type="submit" disabled={busy || kit.trim().length < 20}>{t('settings.account.storage.join.restore')}</Button>
          </div>
        </form>
      ) : null}
      <p className={`min-h-4 ${SETTINGS_HELPER_CLASS}`}>{ended}</p>
    </div>
  );
};

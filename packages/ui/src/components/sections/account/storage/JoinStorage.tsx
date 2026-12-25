import React from 'react';

import { SettingsGroupTitle, SETTINGS_HELPER_CLASS } from '@/components/sections/shared/SettingsSection';
import { Button } from '@/components/ui/button';
import { BusyButton } from '@/components/sections/BusyButton';
import { usePendingWork } from '@/components/sections/usePendingWork';
import { BusyDots } from '@/components/ui/busy-dots';
import { Input } from '@/components/ui/input';
import { useQrDataUrl } from '@/hooks/useQrDataUrl';
import { groupedMatch } from '@/lib/account/groupedMatch';
import type { AccountKeys } from '@/lib/account/storage';
import { useI18n } from '@/lib/i18n';

import { enrolmentWaitingText } from './storageStatusText';

type T = ReturnType<typeof useI18n>['t'];
type Enrolment = NonNullable<AccountKeys['enrolment']>;

const endedMessage = (t: T, reason: AccountKeys['enrolmentEnded']) => {
  switch (reason) {
    case 'denied': return t('settings.account.storage.join.denied');
    case 'expired': return t('settings.account.storage.join.expired');
    case 'failed': return t('settings.account.storage.join.failed');
    case 'gone': return t('settings.account.storage.join.gone');
    default: return null;
  }
};

export const EnrolmentCodePanel: React.FC<{ enrolment: Enrolment; busy: boolean; onCancel: () => void; onMatchSeen: () => void }> = ({ enrolment, busy, onCancel, onMatchSeen }) => {
  const { t, locale } = useI18n();
  const [typed, setTyped] = React.useState(false);
  const qr = useQrDataUrl(enrolment.link ?? null);
  const time = new Date(enrolment.expiresAt).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  return (
    <div className="oc-tile-inset space-y-3 rounded-md p-3">
      {enrolment.match ? (
        <div className="space-y-1">
          <SettingsGroupTitle>{t('settings.account.storage.code.matchTitle')}</SettingsGroupTitle>
          <p className="typography-meta text-muted-foreground">{t('settings.account.storage.code.matchDescription')}</p>
          <p className="font-mono text-3xl tracking-widest text-foreground" aria-live="polite">{groupedMatch(enrolment.match)}</p>
          {enrolment.matchConfirmed ? null : (
            <BusyButton size="sm" busy={busy} onClick={onMatchSeen}>{t('settings.account.storage.code.matchSeen')}</BusyButton>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          <div className="space-y-1">
            <SettingsGroupTitle>{t('settings.account.storage.code.title')}</SettingsGroupTitle>
            <p className="typography-meta text-muted-foreground">{t('settings.account.storage.code.description')}</p>
          </div>
          {qr ? <img src={qr} alt={t('settings.account.storage.code.qrAlt')} className="size-44 rounded-md bg-white p-1" /> : null}
          {enrolment.check ? (
            <p className="typography-meta text-muted-foreground">{t('settings.account.storage.code.check', { code: groupedMatch(enrolment.check) })}</p>
          ) : null}
          {typed ? (
            <code className="inline-block select-all rounded-md border border-[var(--interactive-border)] bg-[var(--surface-elevated)] px-3 py-1.5 font-mono text-xl tracking-widest text-foreground">
              {enrolment.code}
            </code>
          ) : (
            <Button size="sm" variant="ghost" className="px-0" onClick={() => setTyped(true)}>{t('settings.account.storage.code.showTyped')}</Button>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="typography-micro text-muted-foreground">
          {enrolmentWaitingText(t, enrolment)}<BusyDots /> {t('settings.account.storage.code.expires', { time })}
        </span>
        <Button size="sm" variant="ghost" disabled={busy} onClick={onCancel}>{t('settings.common.actions.cancel')}</Button>
      </div>
    </div>
  );
};

export const JoinStorage: React.FC<{
  keys: AccountKeys;
  busy: boolean;
  canScan: boolean;
  onStartEnrolment: () => void;
  onScan: () => Promise<void>;
  onRestore: (kit: string) => Promise<boolean>;
}> = ({ keys, busy, canScan, onStartEnrolment, onScan, onRestore }) => {
  const { t } = useI18n();
  const [withKit, setWithKit] = React.useState(false);
  const [kit, setKit] = React.useState('');
  const kitId = React.useId();
  const [restoring, trackRestore] = usePendingWork();
  const ended = endedMessage(t, keys.enrolmentEnded);

  return (
    <div className="space-y-3">
      <p className="typography-ui-label text-foreground">{t('settings.account.storage.join.description')}</p>
      <div className="flex flex-wrap gap-2">
        <BusyButton size="sm" busy={busy} onClick={onStartEnrolment}>{t('settings.account.storage.join.withCode')}</BusyButton>
        {canScan ? <BusyButton size="sm" variant="outline" busy={busy} onClick={onScan}>{t('settings.account.storage.join.scan')}</BusyButton> : null}
        <Button size="sm" variant="outline" aria-pressed={withKit} disabled={busy} onClick={() => setWithKit((value) => !value)}>
          {t('settings.account.storage.join.withKit')}
        </Button>
      </div>
      {withKit ? (
        <form
          className="space-y-1"
          onSubmit={(event) => {
            event.preventDefault();
            trackRestore(onRestore(kit.trim()).then((done) => { if (done) setKit(''); }));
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
            <BusyButton size="sm" type="submit" busy={busy} pending={restoring} disabled={kit.trim().length < 20}>{t('settings.account.storage.join.restore')}</BusyButton>
          </div>
        </form>
      ) : null}
      <p className={`min-h-4 ${SETTINGS_HELPER_CLASS}`}>{ended}</p>
    </div>
  );
};

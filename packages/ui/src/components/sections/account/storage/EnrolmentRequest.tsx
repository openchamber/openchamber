import React from 'react';

import { Button } from '@/components/ui/button';
import { BusyDots } from '@/components/ui/busy-dots';
import { Input } from '@/components/ui/input';
import type { AccountKeys } from '@/lib/account/storage';
import { useI18n } from '@/lib/i18n';

export type EnrolmentRequestData = AccountKeys['pendingEnrolments'][number];

export type EnrolmentRequestActions = {
  onApprove: (request: EnrolmentRequestData, code: string) => Promise<string | null>;
  onDeny: (request: EnrolmentRequestData) => void;
  onStartMatch: (request: EnrolmentRequestData) => void;
  onConfirmMatch: (request: EnrolmentRequestData, code: string) => void;
  onScan: ((request: EnrolmentRequestData) => void) | null;
};

const grouped = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`;

export const EnrolmentRequest: React.FC<{ request: EnrolmentRequestData; busy: boolean; actions: EnrolmentRequestActions }> = ({ request, busy, actions }) => {
  const { t } = useI18n();
  const [typing, setTyping] = React.useState(false);
  const [code, setCode] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const codeId = React.useId();
  const name = request.deviceName ?? t('settings.account.storage.requests.unnamed');
  const match = request.match ?? null;

  return (
    <div className="space-y-2 rounded-md bg-[var(--surface-elevated)] p-3">
      <p className="typography-ui-label text-foreground">{t('settings.account.storage.requests.ask', { device: name })}</p>

      {match?.state === 'choose' ? (
        <div className="space-y-1.5">
          <p className="typography-meta text-muted-foreground">{t('settings.account.storage.requests.matchPick', { device: name })}</p>
          <div className="flex flex-wrap gap-2">
            {match.choices.map((choice) => (
              <Button key={choice} size="sm" variant="outline" className="font-mono tracking-widest" disabled={busy} onClick={() => actions.onConfirmMatch(request, choice)}>
                {grouped(choice)}
              </Button>
            ))}
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => actions.onDeny(request)}>{t('settings.account.storage.requests.matchNone')}</Button>
          </div>
        </div>
      ) : match?.state === 'waiting' ? (
        <p className="typography-meta text-muted-foreground">{t('settings.account.storage.requests.matchWaiting', { device: name })}<BusyDots /></p>
      ) : match?.state === 'elsewhere' || match?.state === 'lost' ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="typography-meta text-muted-foreground">
            {t(match.state === 'lost' ? 'settings.account.storage.requests.matchLost' : 'settings.account.storage.requests.matchElsewhere')}
          </p>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => actions.onDeny(request)}>{t('settings.account.storage.requests.deny')}</Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" disabled={busy} onClick={() => actions.onStartMatch(request)}>{t('settings.account.storage.requests.match')}</Button>
          {actions.onScan ? (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => actions.onScan?.(request)}>{t('settings.account.storage.requests.scan')}</Button>
          ) : null}
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => actions.onDeny(request)}>{t('settings.account.storage.requests.deny')}</Button>
        </div>
      )}

      {match?.state !== 'choose' ? (
        typing ? (
          <form
            className="space-y-1"
            onSubmit={(event) => {
              event.preventDefault();
              void actions.onApprove(request, code).then((problem) => {
                setError(problem);
                if (!problem) setCode('');
              });
            }}
          >
            <label htmlFor={codeId} className="typography-meta text-muted-foreground">{t('settings.account.storage.requests.codeLabel', { device: name })}</label>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                id={codeId}
                value={code}
                onChange={(event) => setCode(event.target.value)}
                placeholder="XXXX-XXXX-XXXX"
                autoComplete="off"
                spellCheck={false}
                maxLength={16}
                className="w-44 font-mono uppercase tracking-wider"
              />
              <Button size="sm" type="submit" disabled={busy || code.replace(/[\s-]/g, '').length !== 12}>{t('settings.account.storage.requests.approve')}</Button>
            </div>
            <p className="min-h-4 typography-meta text-[var(--status-error)]">{error}</p>
          </form>
        ) : (
          <Button size="xs" variant="ghost" className="px-0" onClick={() => setTyping(true)}>{t('settings.account.storage.requests.typeInstead')}</Button>
        )
      ) : null}
    </div>
  );
};

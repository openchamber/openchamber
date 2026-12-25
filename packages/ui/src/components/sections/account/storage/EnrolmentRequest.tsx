import React from 'react';

import { BusyButton } from '@/components/sections/BusyButton';
import { usePendingWork } from '@/components/sections/usePendingWork';
import { BusyDots } from '@/components/ui/busy-dots';
import { Input } from '@/components/ui/input';
import { groupedMatch } from '@/lib/account/groupedMatch';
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

export const EnrolmentRequest: React.FC<{ request: EnrolmentRequestData; busy: boolean; actions: EnrolmentRequestActions }> = ({ request, busy, actions }) => {
  const { t } = useI18n();
  const [code, setCode] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const codeId = React.useId();
  const [approving, trackApprove] = usePendingWork();
  const name = request.deviceName ?? t('settings.account.storage.requests.unnamed');
  const match = request.match ?? null;

  return (
    <div className="space-y-2 oc-tile rounded-[var(--oc-radius-tile)] p-3">
      <p className="typography-ui-label text-foreground">{t('settings.account.storage.requests.ask', { device: name })}</p>

      {match?.state === 'choose' ? (
        <div className="space-y-1.5">
          <p className="typography-meta text-muted-foreground">{t('settings.account.storage.requests.matchPick', { device: name })}</p>
          <div className="flex flex-wrap gap-2">
            {match.choices.map((choice) => (
              <BusyButton key={choice} size="sm" variant="outline" className="font-mono tracking-widest" busy={busy} onClick={() => actions.onConfirmMatch(request, choice)}>
                {groupedMatch(choice)}
              </BusyButton>
            ))}
            <BusyButton size="sm" variant="ghost" busy={busy} onClick={() => actions.onDeny(request)}>{t('settings.account.storage.requests.matchNone')}</BusyButton>
          </div>
        </div>
      ) : (
        <>
          {match?.state === 'waiting' ? (
            <p className="typography-meta text-muted-foreground">{t('settings.account.storage.requests.matchWaiting', { device: name })}<BusyDots /></p>
          ) : match ? (
            <p className="typography-meta text-muted-foreground">
              {t(match.state === 'lost' ? 'settings.account.storage.requests.matchLost' : 'settings.account.storage.requests.matchElsewhere')}
            </p>
          ) : null}
          <form
            className="space-y-1"
            onSubmit={(event) => {
              event.preventDefault();
              trackApprove(actions.onApprove(request, code).then((problem) => {
                setError(problem);
                if (!problem) setCode('');
              }));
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
              <BusyButton size="sm" type="submit" busy={busy} pending={approving} disabled={code.replace(/[\s-]/g, '').length !== 12}>{t('settings.account.storage.requests.approve')}</BusyButton>
              {actions.onScan ? (
                <BusyButton type="button" size="sm" variant="outline" busy={busy} onClick={() => actions.onScan?.(request)}>{t('settings.account.storage.requests.scan')}</BusyButton>
              ) : null}
              {match ? null : (
                <BusyButton type="button" size="sm" variant="ghost" busy={busy} onClick={() => actions.onStartMatch(request)}>{t('settings.account.storage.requests.match')}</BusyButton>
              )}
              <BusyButton type="button" size="sm" variant="ghost" busy={busy} onClick={() => actions.onDeny(request)}>{t('settings.account.storage.requests.deny')}</BusyButton>
            </div>
            <p className="min-h-4 typography-meta text-[var(--status-error)]">{error}</p>
          </form>
        </>
      )}
    </div>
  );
};

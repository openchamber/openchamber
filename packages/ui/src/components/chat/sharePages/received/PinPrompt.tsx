import React from 'react';

import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useI18n } from '@/lib/i18n';
import { openReceivedPage, type ReceivedPage } from '@/lib/received-pages/api';
import { isSharingTurnedOff } from '@/lib/share-pages/api';
import { cn } from '@/lib/utils';

import { PinField } from './PinField';

export function PinPrompt({ receivedId, onPage, onFailure, centered = false, showHint = true, autoFocus = true, rejectedAttempts }: {
  receivedId: string;
  centered?: boolean;
  showHint?: boolean;
  autoFocus?: boolean;
  rejectedAttempts?: number;
  onPage: (page: ReceivedPage) => void;
  onFailure: (error: Error) => void;
}) {
  const { t } = useI18n();
  const status = React.useId();
  const [busy, setBusy] = React.useState(false);
  const [attempts, setAttempts] = React.useState(rejectedAttempts);
  const [retry, setRetry] = React.useState<string | null>(null);
  const [resets, setResets] = React.useState(0);
  const active = React.useRef(false);

  const submit = React.useCallback(async (pin: string) => {
    if (active.current || !/^\d{6}$/.test(pin)) return;
    active.current = true;
    setBusy(true);
    setRetry(null);
    setAttempts(undefined);
    try {
      const next = await openReceivedPage(receivedId, pin);
      onPage(next);
      if (next.pinRejected && next.status === 'open') {
        setAttempts(next.attemptsLeft ?? 0);
        setResets((value) => value + 1);
      }
    } catch (failure) {
      if (failure instanceof Error && isSharingTurnedOff(failure)) onFailure(failure);
      else {
        setRetry(pin);
        setResets((value) => value + 1);
      }
    } finally {
      active.current = false;
      setBusy(false);
    }
  }, [receivedId, onPage, onFailure]);

  const error = retry ? t('chat.sharedPage.openFailed')
    : attempts !== undefined ? t('chat.sharedPage.pin.wrong', { count: attempts }) : null;
  return (
    <div className={cn('flex min-w-0 max-w-full flex-col gap-1.5', centered && 'items-center text-center')}>
      <PinField resetKey={resets} autoFocus={autoFocus} onComplete={submit} disabled={busy} invalid={Boolean(error)} describedBy={status} />
      <div id={status} role="status" className={cn('flex min-h-5 items-center gap-1.5 typography-meta', error ? 'text-[var(--status-error-text)]' : 'text-muted-foreground')}>
        {busy ? <Spinner className="size-3.5 shrink-0" aria-hidden /> : null}
        {error ?? (showHint ? t('chat.sharedPage.pin.hint') : null)}
        {retry ? <Button type="button" variant="ghost" size="xs" className="pointer-coarse:min-h-9" onClick={() => void submit(retry)}>{t('chat.sharedPage.retry')}</Button> : null}
      </div>
    </div>
  );
}

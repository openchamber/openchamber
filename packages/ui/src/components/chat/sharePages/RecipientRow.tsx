import React from 'react';

import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { toast } from '@/components/ui';
import { Button } from '@/components/ui/button';
import { useConfirmDialog } from '@/components/ui/confirm-dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Spinner } from '@/components/ui/spinner';
import { copyTextToClipboard } from '@/lib/clipboard';
import { useI18n } from '@/lib/i18n';
import {
  cancelSharePageRecipient,
  dismissSharePageRecipient,
  isSharingTurnedOff,
  resendSharePageRecipient,
  type SharePageGroup,
  type ShareRecipient,
} from '@/lib/share-pages/api';

import { useCopyConfirmation } from '../useCopyConfirmation';
import { OpenChamberBadge } from './accountBadges';
import { ContactChoice } from './ContactChoice';
import { formatMoment, formatTimeLeft, useMinuteClock } from './recipientTime';

type Translate = ReturnType<typeof useI18n>['t'];

export type RowRecipient = Pick<ShareRecipient, 'recipientId' | 'label' | 'delivery' | 'email' | 'status' | 'link' | 'pin' | 'opens' | 'error' | 'expiresAt'>
  & Partial<Pick<ShareRecipient, 'answeredAt' | 'answerSummary' | 'sentAt' | 'openedAt' | 'delivered' | 'dismissed'>>;

type StatusLook = { icon: IconName | null; text: string; color?: string };

function recipientLook(recipient: RowRecipient, now: number, t: Translate): StatusLook {
  const account = recipient.delivery === 'account';
  switch (recipient.status) {
    case 'draft':
      return { icon: 'edit', text: t('chat.sharePage.status.draft') };
    case 'preparing':
      return { icon: null, text: account ? t('chat.sharePage.status.sending') : t('chat.sharePage.status.preparing') };
    case 'confirm':
    case 'no-account':
      return { icon: 'time', text: t('chat.sharePage.status.waitingForYou'), color: 'var(--status-warning)' };
    case 'open': {
      const opened = recipient.openedAt ?? (recipient.opens.length ? Math.max(...recipient.opens) : null);
      if (opened === null) return account ? { icon: 'check', text: t('chat.sharePage.status.delivered') } : { icon: 'time', text: t('chat.sharePage.status.notOpened') };
      const { time, sameDay } = formatMoment(opened, now);
      return { icon: 'eye', text: sameDay ? t('chat.sharePage.status.openedAt', { time }) : t('chat.sharePage.status.openedOn', { date: time }) };
    }
    case 'answered': {
      const color = 'var(--status-success)';
      const answeredAt = recipient.answeredAt ?? null;
      if (answeredAt === null) return { icon: 'checkbox-circle', text: t('chat.sharePage.status.answered'), color };
      const { time, sameDay } = formatMoment(answeredAt, now);
      return { icon: 'checkbox-circle', text: sameDay ? t('chat.sharePage.status.answeredAt', { time }) : t('chat.sharePage.status.answeredOn', { date: time }), color };
    }
    case 'locked':
      return { icon: 'lock', text: t('chat.sharePage.status.locked'), color: 'var(--status-error)' };
    case 'expired':
      return { icon: 'time', text: t(recipient.dismissed ? 'chat.sharePage.status.dismissed' : 'chat.sharePage.status.expired') };
    case 'cancelled':
      return { icon: 'close-circle', text: account ? t('chat.sharePage.status.withdrawn') : t('chat.sharePage.status.cancelled') };
    case 'failed':
      return { icon: 'error-warning', text: account ? t('chat.sharePage.status.sendFailed') : t('chat.sharePage.status.failed'), color: 'var(--status-error)' };
  }
}

const RESENDABLE = new Set<RowRecipient['status']>(['open', 'locked', 'expired', 'failed']);
const CANCELLABLE = new Set<RowRecipient['status']>(['open', 'locked', 'failed', 'confirm', 'no-account']);

export function RecipientRow({ sessionId, callId, recipient, documentReady, dismissable = false, viewer = false, onGroup, reload, onTurnedOff, children }: {
  sessionId: string;
  callId: string;
  recipient: RowRecipient;
  documentReady: boolean;
  dismissable?: boolean;
  viewer?: boolean;
  onGroup: (group: SharePageGroup) => void;
  reload: () => void | Promise<void>;
  onTurnedOff: (error?: Error) => void;
  children?: React.ReactNode;
}) {
  const { t } = useI18n();
  const now = useMinuteClock();
  const look = recipientLook(recipient, now, t);
  const timeLeft = recipient.status === 'open' && recipient.expiresAt !== null ? formatTimeLeft(recipient.expiresAt, now) : null;
  const { confirm, dialog } = useConfirmDialog();
  const [busy, setBusy] = React.useState(false);
  const account = recipient.delivery === 'account';

  const run = async (work: () => Promise<SharePageGroup | null>, failure: string) => {
    setBusy(true);
    try {
      const next = await work();
      if (next) onGroup(next);
      else await reload();
      return next;
    } catch (error) {
      if (error instanceof Error && isSharingTurnedOff(error)) onTurnedOff(error);
      else toast.error(failure, { description: error instanceof Error ? error.message : String(error) });
      return null;
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    const confirmed = await confirm(account ? {
      title: t('chat.sharePage.account.cancelConfirm.title', { label: recipient.label }),
      message: t('chat.sharePage.account.cancelConfirm.message', { label: recipient.label }),
      action: t('chat.sharePage.account.cancel'),
      decline: t('chat.sharePage.account.cancelConfirm.keep'),
      destructive: true,
    } : {
      title: t('chat.sharePage.cancelConfirm.title', { label: recipient.label }),
      message: t('chat.sharePage.cancelConfirm.message', { label: recipient.label }),
      action: t('chat.sharePage.cancel'),
      decline: t('chat.sharePage.cancelConfirm.keep'),
      destructive: true,
    });
    if (confirmed) await run(() => cancelSharePageRecipient(sessionId, callId, recipient.recipientId), t('chat.sharePage.cancelFailed'));
  };

  const dismiss = () => run(() => dismissSharePageRecipient(sessionId, callId, recipient.recipientId), t('chat.sharePage.dismissFailed'));

  const resend = async () => {
    if (recipient.status === 'open' || recipient.status === 'locked') {
      const confirmed = await confirm(account ? {
        title: t('chat.sharePage.account.resendConfirm.title', { label: recipient.label }),
        message: t('chat.sharePage.account.resendConfirm.message'),
        action: t('chat.sharePage.account.resend'),
        decline: t('chat.sharePage.account.cancelConfirm.keep'),
      } : {
        title: t('chat.sharePage.resendConfirm.title', { label: recipient.label }),
        message: t('chat.sharePage.resendConfirm.message'),
        action: t('chat.sharePage.resend'),
        decline: t('chat.sharePage.resendConfirm.keep'),
      });
      if (!confirmed) return;
    }
    const next = await run(() => resendSharePageRecipient(sessionId, callId, recipient.recipientId), t('chat.sharePage.resendFailed'));
    const resent = next?.recipients.find((entry) => entry.recipientId === recipient.recipientId);
    if (!resent) return;
    if (resent.status === 'confirm' || resent.status === 'no-account') return;
    if (resent.delivery === 'account' ? resent.status === 'open' : Boolean(resent.link && resent.pin)) {
      toast.success(resent.delivery === 'account' ? t('chat.sharePage.account.resent', { label: recipient.label }) : t('chat.sharePage.resent', { label: recipient.label }));
    } else toast.error(t('chat.sharePage.resendFailed'), { description: resent.error ?? undefined });
  };

  const canResend = documentReady && RESENDABLE.has(recipient.status);
  const canCancel = CANCELLABLE.has(recipient.status);
  const canDismiss = dismissable && recipient.status === 'expired' && !recipient.dismissed;
  const sent = viewer && recipient.sentAt ? formatMoment(recipient.sentAt, now) : null;

  return (
    <li className="min-w-0">
      <div className={viewer ? 'grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2 text-[0.8125rem]' : 'flex min-w-0 items-center gap-2 text-[0.8125rem]'}>
        <span className={viewer ? 'flex min-w-0 flex-wrap items-center gap-1.5 [overflow-wrap:anywhere]' : 'flex min-w-0 max-w-[55%] shrink-0 items-center gap-1.5'}>
          <span className={viewer ? 'font-medium text-foreground' : 'min-w-0 truncate font-medium text-foreground'} dir="auto" title={recipient.email ?? undefined}>{recipient.label}</span>
          {account && recipient.email && recipient.email !== recipient.label ? <span className={viewer ? 'text-muted-foreground' : 'min-w-0 truncate text-muted-foreground'} dir="ltr">{recipient.email}</span> : null}
          {account ? <OpenChamberBadge /> : null}
        </span>
        <span className="col-start-1 row-start-2 flex min-w-0 flex-1 items-center gap-1 text-muted-foreground" style={look.color ? { color: look.color } : undefined}>
          {recipient.status === 'preparing' ? <Spinner className="size-3.5" aria-hidden /> : look.icon ? <Icon name={look.icon} className="size-3.5 shrink-0" /> : null}
          <span className={viewer ? 'min-w-0' : 'min-w-0 truncate'}>
            {look.text}
            {timeLeft ? <span className="text-muted-foreground"> · {t('chat.sharePage.expires', { time: timeLeft })}</span> : null}
          </span>
        </span>
        {canResend || canCancel || canDismiss ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" size="xs" variant="ghost" className="col-start-2 row-span-2 row-start-1 shrink-0 pointer-coarse:size-9" disabled={busy} aria-busy={busy} aria-label={t('chat.sharePage.recipientActions', { label: recipient.label })}>
                {busy ? <Spinner className="size-3.5" aria-hidden /> : <Icon name="more" className="size-3.5" />}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {canResend ? (
                <DropdownMenuItem onSelect={() => { void resend(); }}>
                  <Icon name="send-plane" className="size-3.5 shrink-0" />
                  {account ? t('chat.sharePage.account.resend') : t('chat.sharePage.resend')}
                </DropdownMenuItem>
              ) : null}
              {canDismiss ? (
                <DropdownMenuItem onSelect={() => { void dismiss(); }}>
                  <Icon name="close-circle" className="size-3.5 shrink-0" />
                  {t('chat.sharePage.dismiss')}
                </DropdownMenuItem>
              ) : null}
              {canCancel ? (
                <DropdownMenuItem variant="destructive" onSelect={() => { void cancel(); }}>
                  <Icon name="close-circle" className="size-3.5 shrink-0" />
                  {account ? t('chat.sharePage.account.cancel') : t('chat.sharePage.cancel')}
                </DropdownMenuItem>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
      {sent ? <p className="text-xs text-muted-foreground">
        {sent.sameDay ? t('chat.sharePage.waiting.sentAt', { time: sent.time }) : t('chat.sharePage.waiting.sentOn', { date: sent.time })}
        {recipient.delivered != null ? <> · {recipient.delivered ? t('chat.sharePage.viewer.delivered') : t('chat.sharePage.viewer.pending')}</> : null}
      </p> : null}
      {!viewer && recipient.status === 'answered' && recipient.answerSummary ? (
        <p dir="auto" className="mt-0.5 line-clamp-4 whitespace-pre-line text-[0.8125rem] text-foreground oc-ui-start-align">{recipient.answerSummary}</p>
      ) : null}
      {recipient.status === 'failed' && recipient.error ? (
        <p dir="auto" className="mt-0.5 text-[0.8125rem] text-muted-foreground">{recipient.error}</p>
      ) : null}
      {recipient.status === 'open' && recipient.link && recipient.pin ? (
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <CopyButton icon="link" label={t('chat.sharePage.copyLink')} value={recipient.link} />
          <CopyButton icon="key" label={t('chat.sharePage.copyPin')} value={recipient.pin} />
        </div>
      ) : null}
      {recipient.status === 'confirm' || recipient.status === 'no-account' ? (
        <ContactChoice sessionId={sessionId} callId={callId} recipient={recipient} onGroup={onGroup} onTurnedOff={onTurnedOff} />
      ) : null}
      {children}
      {dialog}
    </li>
  );
}

function CopyButton({ icon, label, value }: { icon: IconName; label: string; value: string }) {
  const { t } = useI18n();
  const confirmation = useCopyConfirmation();
  const copied = confirmation.copied === value;
  const copy = async () => {
    const result = await copyTextToClipboard(value);
    if (result.ok) confirmation.confirm(value);
    else toast.error(t('chat.sharePage.copyFailed'));
  };
  return (
    <Button type="button" size="sm" variant="outline" className="pointer-coarse:h-9" onClick={() => { void copy(); }}>
      <Icon name={copied ? 'check' : icon} className="size-3.5" />
      {label}
      <span role="status" className="sr-only">{copied ? t('chat.messageBody.toast.copied') : null}</span>
    </Button>
  );
}

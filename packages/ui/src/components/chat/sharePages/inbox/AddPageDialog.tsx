import React from 'react';

import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { useI18n } from '@/lib/i18n';
import { setReceivedPageArchived, type ReceivedPage } from '@/lib/received-pages/api';
import { findShareLink } from '@/lib/received-pages/link';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { isSharingTurnedOff } from '@/lib/share-pages/api';

import type { SharedPageRoute } from '../pageRoute';
import { PinPrompt } from '../received/PinPrompt';
import { registerInvitation } from '../received/takeShareLink';
import { markReceivedPageArchived, reloadReceivedPages } from '../received/receivedPagesStore';
import { DEFAULT_SHARE_HOST } from './inboxModel';

type Step =
  | { kind: 'link'; error: 'notLink' | 'failed' | 'restoreFailed' | 'turnedOff' | null; busy: boolean }
  | { kind: 'pin'; page: ReceivedPage; isCurrent: () => boolean };

export function AddPageDialog({ open, onOpenChange, bases, onOpen }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  bases: readonly string[];
  onOpen: (route: SharedPageRoute, title: string) => void;
}) {
  const { t } = useI18n();
  const [text, setText] = React.useState('');
  const [step, setStep] = React.useState<Step>({ kind: 'link', error: null, busy: false });
  const attempt = React.useRef(0);

  React.useLayoutEffect(() => () => {
    attempt.current += 1;
  }, []);

  const changeOpen = React.useCallback((next: boolean) => {
    if (!next) {
      attempt.current += 1;
      setText('');
      setStep({ kind: 'link', error: null, busy: false });
    }
    onOpenChange(next);
  }, [onOpenChange]);

  const finish = React.useCallback((page: ReceivedPage) => {
    reloadReceivedPages();
    changeOpen(false);
    onOpen({ kind: 'received', receivedId: page.receivedId }, page.title || t('chat.sharedPage.untitled'));
  }, [changeOpen, onOpen, t]);

  const submit = React.useCallback(async (value: string) => {
    const link = findShareLink(value, bases);
    if (!link) {
      setStep({ kind: 'link', error: 'notLink', busy: false });
      return;
    }
    const request = ++attempt.current;
    const current = captureRuntimeInstance();
    const isCurrent = () => request === attempt.current && current();
    let restoring = false;
    setStep({ kind: 'link', error: null, busy: true });
    try {
      const { page, pinFailed } = await registerInvitation(link);
      if (!isCurrent()) return;
      if (pinFailed) {
        setStep({ kind: 'link', error: 'failed', busy: false });
        return;
      }
      if (page.archivedAt) {
        restoring = true;
        await setReceivedPageArchived(page.receivedId, false);
        if (!current()) return;
        markReceivedPageArchived(page.receivedId, null);
        if (request !== attempt.current) return;
      }
      setText('');
      if (page.opened || page.status !== 'open') finish(page);
      else setStep({ kind: 'pin', page, isCurrent });
    } catch (error) {
      if (!isCurrent()) return;
      const turnedOff = error instanceof Error && isSharingTurnedOff(error);
      setStep({ kind: 'link', error: turnedOff ? 'turnedOff' : restoring ? 'restoreFailed' : 'failed', busy: false });
    }
  }, [bases, finish]);

  const linkError = step.kind === 'link' && step.error
    ? t(step.error === 'notLink' ? 'chat.sharedPage.add.notLink'
      : step.error === 'turnedOff' ? 'chat.sharedPage.turnedOff'
      : step.error === 'restoreFailed' ? 'chat.sharedPage.inbox.archive.restoreFailed' : 'chat.sharedPage.add.failed')
    : null;
  const host = step.kind === 'pin' && step.page.host !== DEFAULT_SHARE_HOST ? step.page.host : null;

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogContent className="max-w-md" data-component="add-shared-page">
        <DialogHeader>
          <DialogTitle>{t('chat.sharedPage.add.title')}</DialogTitle>
          <DialogDescription>
            {step.kind === 'pin' ? t('chat.sharedPage.add.pinDescription') : t('chat.sharedPage.add.description')}
          </DialogDescription>
        </DialogHeader>
        {step.kind === 'link' ? (
          <form
            className="flex flex-col gap-1.5"
            onSubmit={(event) => {
              event.preventDefault();
              void submit(text);
            }}
          >
            <div className="flex items-center gap-2">
              <Input
                value={text}
                dir="ltr"
                autoFocus
                readOnly={step.busy}
                aria-label={t('chat.sharedPage.add.linkLabel')}
                aria-invalid={Boolean(linkError)}
                placeholder={t('chat.sharedPage.add.placeholder')}
                className="min-w-0 flex-1"
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  setText(value);
                  if (step.error) setStep({ kind: 'link', error: null, busy: false });
                  if (!step.busy && findShareLink(value, bases)) void submit(value);
                }}
              />
              <Button type="submit" disabled={step.busy || !text.trim()} className="shrink-0">
                {step.busy ? <Spinner className="size-3.5" aria-hidden /> : null}
                {t('chat.sharedPage.add.open')}
              </Button>
            </div>
            <p role="status" className={linkError ? 'min-h-5 typography-meta text-[var(--status-error-text)]' : 'min-h-5 typography-meta text-muted-foreground'}>
              {linkError ?? t('chat.sharedPage.add.hint')}
            </p>
          </form>
        ) : (
          <div className="flex flex-col items-center gap-2">
            {host ? <span dir="ltr" className="typography-meta text-muted-foreground">{host}</span> : null}
            <PinPrompt
              receivedId={step.page.receivedId}
              rejectedAttempts={step.page.pinRejected ? step.page.attemptsLeft ?? 0 : undefined}
              centered
              onPage={(next) => {
                if (!step.isCurrent()) return;
                if (next.opened || next.status !== 'open') finish(next);
                else setStep({ ...step, page: next });
              }}
              onFailure={() => {
                if (step.isCurrent()) setStep({ kind: 'link', error: 'turnedOff', busy: false });
              }}
            />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

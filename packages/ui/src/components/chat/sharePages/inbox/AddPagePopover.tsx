import React from 'react';
import { Popover } from '@base-ui/react/popover';

import { FloatingFieldClose } from '@/components/comments/FloatingCommentPill';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { dropdownMenuPopupClass } from '@/components/ui/dropdown-menu.styles';
import { GlassRedrawGuard } from '@/components/ui/glass-redraw-guard';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useI18n } from '@/lib/i18n';
import { useHeightMorphRef } from '@/lib/motion/useSizeMorph';
import { setReceivedPageArchived, type ReceivedPage } from '@/lib/received-pages/api';
import { findShareLink } from '@/lib/received-pages/link';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { isSharingTurnedOff } from '@/lib/share-pages/api';
import { cn } from '@/lib/utils';

import type { SharedPageRoute } from '../pageRoute';
import { PinPrompt } from '../received/PinPrompt';
import { registerInvitation } from '../received/takeShareLink';
import { markReceivedPageArchived, reloadReceivedPages } from '../received/receivedPagesStore';
import { DEFAULT_SHARE_HOST } from './inboxModel';

type Step =
  | { kind: 'link'; error: 'notLink' | 'failed' | 'restoreFailed' | 'turnedOff' | null; busy: boolean }
  | { kind: 'pin'; page: ReceivedPage; isCurrent: () => boolean };

type AddPageProps = {
  bases: readonly string[];
  onOpen: (route: SharedPageRoute, title: string) => void;
};

export function AddPagePopover({ disabled, ...props }: AddPageProps & { disabled: boolean }) {
  const { t } = useI18n();
  const label = t('chat.sharedPage.add.title');
  const [open, setOpen] = React.useState(false);
  const trigger = React.useRef<HTMLButtonElement>(null);
  const popupId = React.useId();
  const dismiss = () => {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  };
  const [boundary, setBoundary] = React.useState<Pick<DOMRect, 'x' | 'y' | 'width' | 'height'>>();
  const watchBoundary = React.useCallback((element: HTMLDivElement | null) => {
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setBoundary({ x: 0, y: 0, width, height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button ref={trigger} type="button" variant="ghost" size="sm" disabled={disabled}
            aria-label={label} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? popupId : undefined}
            onClick={() => setOpen(true)}
            className="size-7 shrink-0 p-0 pointer-coarse:size-9 aria-expanded:bg-interactive-selection aria-expanded:text-interactive-selection-foreground">
            <Icon name="add" className="size-3.5" />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="bottom" sideOffset={6}>{label}</TooltipContent>
      </Tooltip>
      {open ? (
        <Popover.Root open modal={false} onOpenChange={(_, details) => {
          if (details.reason === 'escape-key') dismiss();
          else details.cancel();
        }}>
          <Popover.Portal>
            <div ref={watchBoundary} className="oc-keyboard-inset-surface oc-keyboard-inset-snap pointer-events-none fixed inset-0" />
            <Popover.Positioner anchor={trigger} collisionBoundary={boundary} collisionPadding={12} align="end" sideOffset={8} className="z-[120]">
              <div id={popupId} role="dialog" data-component="add-shared-page" aria-label={label}
                onKeyDownCapture={(event) => {
                  if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
                  event.stopPropagation();
                  dismiss();
                }}
                className={cn(dropdownMenuPopupClass, 'relative w-72 max-w-[calc(100vw-2rem)] p-0')}>
                <GlassRedrawGuard />
                <FloatingFieldClose label={t('dialog.common.actions.close')} onClose={dismiss} />
                <AddPageForm {...props} close={() => setOpen(false)} />
              </div>
            </Popover.Positioner>
          </Popover.Portal>
        </Popover.Root>
      ) : null}
    </>
  );
}

function AddPageForm({ bases, onOpen, close }: AddPageProps & { close: () => void }) {
  const { t } = useI18n();
  const morph = useHeightMorphRef();
  const [text, setText] = React.useState('');
  const [step, setStep] = React.useState<Step>({ kind: 'link', error: null, busy: false });
  const attempt = React.useRef(0);

  React.useLayoutEffect(() => () => {
    attempt.current += 1;
  }, []);

  const finish = React.useCallback((page: ReceivedPage) => {
    reloadReceivedPages();
    close();
    onOpen({ kind: 'received', receivedId: page.receivedId }, page.title || t('chat.sharedPage.untitled'));
  }, [close, onOpen, t]);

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
    <div ref={morph} className="flex max-h-[var(--available-height)] flex-col gap-2 overflow-y-auto p-3 typography-meta">
      <p className="px-1 text-center text-foreground">
        {step.kind === 'pin' ? t('chat.sharedPage.add.pinDescription') : t('chat.sharedPage.add.description')}
      </p>
      {step.kind === 'link' ? (
        <form
          className="flex flex-col gap-1.5"
          onSubmit={(event) => {
            event.preventDefault();
            if (!step.busy) void submit(text);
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
              className="min-w-0 flex-1 pointer-coarse:min-h-9"
              onChange={(event) => {
                const value = event.currentTarget.value;
                setText(value);
                if (step.error) setStep({ kind: 'link', error: null, busy: false });
                if (!step.busy && findShareLink(value, bases)) void submit(value);
              }}
            />
            <Button type="submit" disabled={step.busy || !text.trim()} className="shrink-0 pointer-coarse:min-h-9">
              {step.busy ? <Spinner className="size-3.5" aria-hidden /> : null}
              {t('chat.sharedPage.add.open')}
            </Button>
          </div>
          {linkError ? <p role="alert" className="text-[var(--status-error-text)]">{linkError}</p> : null}
        </form>
      ) : (
        <div className="flex flex-col items-center gap-2">
          {host ? <span dir="ltr" className="max-w-full text-muted-foreground [overflow-wrap:anywhere]">{host}</span> : null}
          <PinPrompt
            receivedId={step.page.receivedId}
            rejectedAttempts={step.page.pinRejected ? step.page.attemptsLeft ?? 0 : undefined}
            centered
            showHint={false}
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
    </div>
  );
}

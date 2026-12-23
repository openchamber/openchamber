import React from 'react';
import { BusyDots } from '@/components/ui/busy-dots';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import { refreshReceivedPage } from '@/lib/received-pages/api';
import { isSharingTurnedOff } from '@/lib/share-pages/api';
import type { ComposerReference } from '../../composer/composerReferences';
import { referenceTextLink } from '../../composer/referenceLinks';
import { PinPrompt } from './PinPrompt';
import { SharedPagePopover } from './SharedPagePopover';
import { receivedStatusLook } from './status';
import { readShareLinkRegistration, sharedPageReady } from './takeShareLink';
import { useReceivedPage } from './useReceivedPage';
import { useReceivedPageText } from './useReceivedPageText';

type SharedPageReference = Extract<ComposerReference, { kind: 'shared-page' }>;

export function SharedPageChip({ reference, onChange, open, onClose, formRef }: {
  reference: SharedPageReference;
  onChange: (next: SharedPageReference) => void;
  open: boolean;
  onClose: (restoreFocus: boolean) => void;
  formRef: React.RefObject<HTMLFormElement | null>;
}) {
  const { t } = useI18n();
  const { receivedId } = reference;
  const state = useReceivedPage(receivedId);
  const { accept, fail } = state;
  const page = state.page?.receivedId === receivedId ? state.page : null;
  const { text, failed, retry } = useReceivedPageText(page);
  const [registrationFailed, setRegistrationFailed] = React.useState(false);
  const [attempts, setAttempts] = React.useState<number>();
  const [check, setCheck] = React.useState<'pending' | 'failed' | 'done'>('pending');
  const latestChange = React.useRef(onChange);
  latestChange.current = onChange;

  React.useEffect(() => {
    if (receivedId) return;
    setRegistrationFailed(false);
    setCheck('pending');
    setAttempts(undefined);
    const pending = readShareLinkRegistration(reference);
    if (!pending) {
      setRegistrationFailed(true);
      return;
    }
    let live = true;
    pending.then(({ page: registered, pinFailed }) => {
      if (!live) return;
      accept(registered);
      if (pinFailed) setCheck('failed');
      else if (registered.pinRejected) {
        setCheck('done');
        setAttempts(registered.attemptsLeft ?? 0);
      }
      latestChange.current({ ...reference, receivedId: registered.receivedId });
    }, (error) => {
      if (!live) return;
      if (error instanceof Error && isSharingTurnedOff(error)) fail(error);
      else setRegistrationFailed(true);
    });
    return () => { live = false; };
  }, [accept, fail, receivedId, reference]);

  const needsPin = page && !page.opened && page.status === 'open';
  const unavailable = page && page.status !== 'open' && page.status !== 'answered';
  React.useEffect(() => {
    if (!receivedId || !needsPin || check !== 'pending') return;
    let live = true;
    void refreshReceivedPage(receivedId).then((next) => {
      if (!live) return;
      accept(next);
      setCheck('done');
    }, (error) => {
      if (!live) return;
      if (error instanceof Error && isSharingTurnedOff(error)) fail(error);
      else setCheck('failed');
    });
    return () => { live = false; };
  }, [accept, check, fail, needsPin, receivedId]);

  React.useEffect(() => {
    if (page?.opened && text) {
      const title = page.title || t('chat.sharedPage.untitled');
      if (!reference.opened || reference.contextText !== text || reference.title !== title) {
        onChange({ ...reference, opened: true, title, contextText: text });
      }
      if (open && !unavailable) onClose(true);
    } else if (sharedPageReady(reference) && (failed || state.missing || state.turnedOff || (page && !page.opened))) {
      onChange({ ...reference, opened: false, contextText: '' });
    }
  }, [failed, onChange, onClose, open, page, reference, state.missing, state.turnedOff, t, text, unavailable]);

  if (!open) return null;
  const retryAction = (message: string, action: () => void) => (
    <div role="alert" className="flex items-center gap-1.5">
      <span className="text-[var(--status-error-text)]">{message}</span>
      <Button type="button" variant="ghost" size="xs" className="pointer-coarse:min-h-9" onClick={action}>{t('chat.sharedPage.retry')}</Button>
    </div>
  );
  let detail: React.ReactNode;
  if (state.turnedOff) detail = t('chat.sharedPage.turnedOff');
  else if (registrationFailed) detail = t('chat.sharedPage.chip.repaste');
  else if (state.missing) detail = t('chat.sharedPage.card.gone');
  else if (failed) detail = retryAction(t('chat.sharedPage.panel.loadFailed'), retry);
  else if (!page && state.error) detail = retryAction(t('chat.sharedPage.panel.loadFailed'), state.reload);
  else if (needsPin && check === 'failed') detail = retryAction(t('chat.sharedPage.chip.relayError'), () => setCheck('pending'));
  else if (needsPin && check === 'done' && receivedId) {
    detail = <PinPrompt receivedId={receivedId} onPage={accept} onFailure={fail} rejectedAttempts={attempts} />;
  } else if (page && (unavailable || (!page.opened && !needsPin))) {
    detail = <span role="status">{t(receivedStatusLook(page).key)}</span>;
  } else {
    detail = <span role="status" className="text-muted-foreground">{t('chat.sharedPage.chip.loading')}<BusyDots /></span>;
  }
  return (
    <SharedPagePopover formRef={formRef} link={referenceTextLink(reference)}
      title={reference.title || t('chat.sharedPage.chip.label', { host: reference.host })} onClose={onClose}>
      {detail}
    </SharedPagePopover>
  );
}

import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { BusyDots } from '@/components/ui/busy-dots';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import { fetchReceivedPageDocument, refreshReceivedPage, type ReceivedPage } from '@/lib/received-pages/api';
import { isSharingTurnedOff } from '@/lib/share-pages/api';
import { planSummaryText } from '@/share-document/authoredAnswers';

import { AnswerReviewView } from './AnswerReviewView';
import { SharedPageActions, type PageAction } from '../inbox/SharedPageActions';
import { useSharedPageForm } from '@/hooks/useSharedPageForm';
import { reviewAnswer } from './answerReview';
import { useReceivedPageTabTitle } from './openReceivedPage';
import { addReceivedPageToChat } from './addReceivedPageToChat';
import { PinPrompt } from './PinPrompt';
import { ReceivedPageFrame } from './ReceivedPageFrame';
import { ReceivedPageSender } from './ReceivedPageSender';
import { receivedStatusLook, takesAnswerNow } from './status';
import { useReceivedPage } from './useReceivedPage';

type PanelProps = {
  receivedId: string;
  onAddedToChat?: () => void;
  canAddToChat?: boolean;
};

export function ReceivedPagePanel(props: PanelProps) {
  return <ReceivedViewer key={props.receivedId} {...props} />;
}

function ReceivedViewer({ receivedId, onAddedToChat, canAddToChat = true }: PanelProps) {
  const { t } = useI18n();
  const state = useReceivedPage(receivedId);
  const { accept, fail, reload } = state;
  const page = state.page;
  const [html, setHtml] = React.useState<string | null>(null);
  const [documentError, setDocumentError] = React.useState(false);
  const [attempt, setAttempt] = React.useState(0);
  const [showAnswer, setShowAnswer] = React.useState(false);
  const focusAnswer = React.useRef<() => void>(null);
  const changed = React.useRef(false);
  const acceptAction = React.useCallback((next: ReceivedPage) => {
    changed.current = true;
    accept(next);
  }, [accept]);
  const opened = page?.opened === true;
  React.useEffect(() => {
    let live = true;
    refreshReceivedPage(receivedId).then((next) => {
      if (live && !changed.current) accept(next);
    }, (error) => {
      if (live && error instanceof Error && isSharingTurnedOff(error)) fail(error);
    });
    return () => { live = false; };
  }, [accept, fail, receivedId]);
  useReceivedPageTabTitle(receivedId, opened ? page?.title ?? null : null);

  React.useEffect(() => {
    if (!opened) {
      setHtml(null);
      return;
    }
    let live = true;
    setDocumentError(false);
    fetchReceivedPageDocument(receivedId).then(
      (document) => { if (live) setHtml(document); },
      (error) => {
        if (!live) return;
        if (error instanceof Error && isSharingTurnedOff(error)) fail(error);
        else setDocumentError(true);
      },
    );
    return () => { live = false; };
  }, [attempt, fail, opened, receivedId]);

  const message = (text: React.ReactNode) => (
    <div className="flex h-full items-center justify-center p-6 text-center text-sm text-muted-foreground">{text}</div>
  );

  const route = { kind: 'received', receivedId } as const;
  const placeholder = (content: React.ReactNode) => (
    <div className="flex h-full min-h-0 flex-col">
      <SharedPageActions route={route} />
      <div className="min-h-0 flex-1">{content}</div>
    </div>
  );
  if (state.turnedOff) return placeholder(message(t('chat.sharedPage.turnedOff')));
  if (state.missing) return placeholder(message(t('chat.sharedPage.card.gone')));
  if (!page) {
    return placeholder(message(state.error ? (
      <span className="flex items-center gap-2">
        {t('chat.sharedPage.panel.loadFailed')}
        <Button type="button" size="xs" variant="ghost" onClick={() => { void reload(); }}>{t('chat.sharedPage.retry')}</Button>
      </span>
    ) : <>{t('chat.sharedPage.panel.loading')}<BusyDots /></>));
  }

  const look = receivedStatusLook(page);
  if (!opened) {
    return placeholder(
      <div className="flex h-full items-center justify-center p-6">
        <div className="flex min-w-0 max-w-sm flex-col items-center gap-3 text-center text-sm">
          <Icon name="pages" className="size-5 text-muted-foreground" />
          {page.status === 'open'
            ? <PinPrompt receivedId={receivedId} onPage={acceptAction} onFailure={fail} centered />
            : <p className="text-muted-foreground" style={look.color ? { color: look.color } : undefined}>{t(look.key)}</p>}
        </div>
      </div>
    );
  }

  const title = page.title || t('chat.sharedPage.untitled');
  const takesAnswer = takesAnswerNow(page);
  const actions: PageAction[] = [];
  if (canAddToChat) actions.push({
    icon: 'chat-ai-3', label: t('chat.sharedPage.panel.askAgent'), variant: 'outline',
    onClick: () => {
      addReceivedPageToChat(page);
      onAddedToChat?.();
    },
  });
  if (takesAnswer) actions.push({
    icon: 'edit', label: t('chat.sharedPage.panel.answer'), variant: 'default',
    disabled: !html, onClick: () => focusAnswer.current?.(),
  });
  else if (page.answer) actions.push({
    icon: 'chat-check', label: t('chat.sharedPage.panel.yourAnswer'), variant: 'chip',
    pressed: showAnswer, onClick: () => setShowAnswer(!showAnswer),
  });
  return (
    <div className="flex h-full min-h-0 flex-col">
      <SharedPageActions route={route} actions={actions}>
        {page.via === 'account' && page.sender ? <ReceivedPageSender sender={page.sender} />
          : <p className="truncate text-muted-foreground" dir="ltr" title={page.host}>{page.host}</p>}
        <span className="flex min-w-0 items-center gap-1.5 [overflow-wrap:anywhere]" style={look.color ? { color: look.color } : undefined}>
          <Icon name={look.icon} className="size-3.5 shrink-0" />
          {t(look.key)}
        </span>
      </SharedPageActions>
      {showAnswer && page.answer ? <SentDecision source={page.source} answer={page.answer} /> : null}
      <div className="min-h-0 flex-1">
        {html ? (
          <ReceivedPageFrame
            focusAnswer={focusAnswer}
            receivedId={receivedId}
            html={html}
            title={title}
            takesAnswer={takesAnswer}
            answer={page.answer?.data ?? null}
            reviewBeforeSending={page.via === 'account'}
            source={page.source}
            onAnswered={acceptAction}
          />
        ) : message(documentError ? (
          <span>{t('chat.sharedPage.panel.loadFailed')} <Button type="button" size="sm" variant="ghost" onClick={() => setAttempt(attempt + 1)}>{t('chat.sharedPage.retry')}</Button></span>
        ) : <>{t('chat.sharedPage.panel.loading')}<BusyDots /></>)}
      </div>
    </div>
  );
}

function SentDecision({ source, answer }: { source: ReceivedPage['source']; answer: NonNullable<ReceivedPage['answer']> }) {
  const { t } = useI18n();
  const form = useSharedPageForm(source?.format === 'ui' ? source.text : null);
  return (
    <section className="mx-3 mb-2 max-h-[45%] overflow-y-auto rounded-lg oc-tile p-3 text-[0.8125rem]">
      <AnswerReviewView review={reviewAnswer(source, answer.data, answer.summary, planSummaryText(t), form)} />
    </section>
  );
}

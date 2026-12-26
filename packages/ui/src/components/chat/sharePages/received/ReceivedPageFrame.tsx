import React from 'react';
import { z } from 'zod';

import { Button, ButtonFeedback } from '@/components/ui/button';
import { useConfirmDialog } from '@/components/ui/confirm-dialog';
import { useThemeSystem } from '@/contexts/useThemeSystem';
import { useI18n } from '@/lib/i18n';
import { FOCUS_REGION } from '@/lib/pointerFocus';
import type { JsonValue } from '@/lib/opencode/model';
import { answerReceivedPage, type ReceivedPage } from '@/lib/received-pages/api';
import { planSummaryText } from '@/share-document/authoredAnswers';
import { SHARE_DOCUMENT_SOURCE, SHARE_VIEWER_SOURCE, type ViewerMessage } from '@/share-document/protocol';

import { AnswerReviewView } from './AnswerReviewView';
import { reviewAnswer, type AnswerReview, type PageQuestions } from './answerReview';
import { buildReceivedPageShell, lockDownReceivedDocument, SHARE_HOST_SOURCE } from './receivedPageDocument';

const submitSchema = z.object({
  source: z.literal(SHARE_DOCUMENT_SOURCE),
  type: z.literal('submit'),
  data: z.json().catch(null),
  summary: z.string(),
  verified: z.boolean().catch(false),
});

type AnswerDraft = { data: JsonValue; summary: string; form: PageQuestions | null };

export function ReceivedPageFrame({ receivedId, html, title, takesAnswer, answer, reviewBeforeSending = false, source = null, onAnswered, focusAnswer }: {
  focusAnswer?: React.Ref<() => void>;
  receivedId: string;
  html: string;
  title: string;
  takesAnswer: boolean;
  answer: JsonValue | null;
  reviewBeforeSending?: boolean;
  source?: ReceivedPage['source'];
  onAnswered: (page: ReceivedPage) => void;
}) {
  const { t, locale } = useI18n();
  const frameRef = React.useRef<HTMLIFrameElement>(null);
  const { currentTheme } = useThemeSystem();
  const colorScheme = currentTheme.metadata.variant === 'dark' ? 'dark' : 'light';
  const answerRef = React.useRef(answer);
  answerRef.current = answer;
  const sendFailedRef = React.useRef(t('chat.sharedPage.panel.sendFailed'));
  const htmlRef = React.useRef(html);
  htmlRef.current = html;
  const shell = React.useMemo(() => buildReceivedPageShell(colorScheme, sendFailedRef.current), [colorScheme]);
  const reply = React.useCallback((message: ViewerMessage) => {
    // external: https://developer.mozilla.org/en-US/docs/Web/API/Window/postMessage Opaque-origin frames require "*" as the target origin.
    frameRef.current?.contentWindow?.postMessage(message, '*');
  }, []);

  const takesAnswerRef = React.useRef(takesAnswer);
  takesAnswerRef.current = takesAnswer;
  const loaded = React.useRef(false);
  const sendInit = React.useCallback(() => {
    const init: ViewerMessage = { source: SHARE_VIEWER_SOURCE, type: 'init', wantsAnswer: takesAnswerRef.current, locale };
    if (answerRef.current !== null) init.answer = answerRef.current;
    reply(init);
  }, [locale, reply]);
  React.useEffect(() => {
    if (loaded.current) sendInit();
  }, [answer, sendInit, takesAnswer]);
  const sending = React.useRef(false);
  const reviewRef = React.useRef(reviewBeforeSending);
  reviewRef.current = reviewBeforeSending;
  const sourceRef = React.useRef(source);
  sourceRef.current = source;
  const [draft, setDraft] = React.useState<AnswerDraft | null>(null);
  const [posting, setPosting] = React.useState(false);
  const reviewRefElement = React.useRef<HTMLDivElement>(null);
  const focusPending = React.useRef(false);
  const focusForm = () => {
    if (reviewRefElement.current) {
      reviewRefElement.current.focus();
    } else if (loaded.current) {
      frameRef.current?.focus({ preventScroll: true });
      frameRef.current?.contentWindow?.postMessage({ source: SHARE_HOST_SOURCE, type: 'focus-answer' }, '*');
    } else {
      focusPending.current = true;
    }
  };
  React.useImperativeHandle(focusAnswer, () => focusForm);
  const sendFailed = t('chat.sharedPage.panel.sendFailed');
  const { confirm, dialog } = useConfirmDialog();
  const confirmTitle = t('chat.sharedPage.confirm.title');
  const confirmSend = t('chat.sharedPage.confirm.send');
  const confirmCancel = t('chat.sharedPage.confirm.cancel');
  React.useEffect(() => {
    const handle = async (event: MessageEvent) => {
      if (event.source !== frameRef.current?.contentWindow) return;
      const parsed = submitSchema.safeParse(event.data);
      if (!parsed.success) return;
      if (!takesAnswerRef.current || sending.current) {
        reply({ source: SHARE_VIEWER_SOURCE, type: 'submit-result', ok: false, error: sendFailed });
        return;
      }
      sending.current = true;
      if (reviewRef.current) {
        const program = sourceRef.current?.format === 'ui' ? sourceRef.current.text : null;
        const form = program === null ? null : await import('../questions').then(({ sharePageForm }) => sharePageForm(program), () => null);
        setDraft({ data: parsed.data.data, summary: parsed.data.summary, form });
        return;
      }
      if (!parsed.data.verified && !await confirm({ title: confirmTitle, message: parsed.data.summary, action: confirmSend, decline: confirmCancel })) {
        sending.current = false;
        reply({ source: SHARE_VIEWER_SOURCE, type: 'submit-result', ok: false, error: sendFailed });
        return;
      }
      answerReceivedPage(receivedId, { data: parsed.data.data, summary: parsed.data.summary })
        .then((page) => {
          reply({ source: SHARE_VIEWER_SOURCE, type: 'submit-result', ok: true, error: null });
          onAnswered(page);
        }, (error) => {
          reply({ source: SHARE_VIEWER_SOURCE, type: 'submit-result', ok: false, error: error instanceof Error ? error.message : sendFailed });
        })
        .finally(() => { sending.current = false; });
    };
    const listener = (event: MessageEvent) => { void handle(event); };
    window.addEventListener('message', listener);
    return () => window.removeEventListener('message', listener);
  }, [confirm, confirmCancel, confirmSend, confirmTitle, onAnswered, receivedId, reply, sendFailed]);

  const editing = t('chat.sharedPage.draft.editing');
  const edit = () => {
    setDraft(null);
    sending.current = false;
    reply({ source: SHARE_VIEWER_SOURCE, type: 'submit-result', ok: false, error: editing });
  };
  const review = draft ? reviewAnswer(source, draft.data, draft.summary, planSummaryText(t), draft.form) : null;
  const sendReviewed = (reviewed: AnswerReview) => {
    setPosting(true);
    answerReceivedPage(receivedId, { data: reviewed.data, summary: reviewed.summary })
      .then((page) => {
        reply({ source: SHARE_VIEWER_SOURCE, type: 'submit-result', ok: true, error: null });
        onAnswered(page);
      }, (error) => {
        reply({ source: SHARE_VIEWER_SOURCE, type: 'submit-result', ok: false, error: error instanceof Error ? error.message : sendFailed });
      })
      .finally(() => {
        setDraft(null);
        setPosting(false);
        sending.current = false;
      });
  };

  return (
    <div className="flex size-full min-h-0 flex-col">
      <iframe
        ref={frameRef}
        title={title}
        src={shell}
        referrerPolicy="no-referrer"
        onLoad={() => {
          loaded.current = true;
          const page = lockDownReceivedDocument(htmlRef.current, answerRef.current);
          frameRef.current?.contentWindow?.postMessage({ source: SHARE_HOST_SOURCE, type: 'page', page }, '*');
          sendInit();
          if (focusPending.current) {
            focusPending.current = false;
            focusForm();
          }
        }}
        className="block min-h-0 w-full flex-1 border-0"
        style={{ colorScheme: currentTheme.metadata.variant }}
      />
      {review ? (
        <div className="flex max-h-[55%] shrink-0 flex-col gap-2 bg-[color-mix(in_srgb,var(--status-info)_8%,transparent)] px-3 py-2.5 text-[0.8125rem]">
          <p className="typography-ui-label text-foreground">{t('chat.sharedPage.draft.label')}</p>
          <div ref={reviewRefElement} tabIndex={-1} {...FOCUS_REGION} className="min-h-0 overflow-y-auto">
            <AnswerReviewView review={review} />
          </div>
          <div className="flex shrink-0 flex-wrap gap-1.5">
            <Button type="button" size="sm" disabled={!takesAnswer || posting || review.problem !== null} aria-busy={posting} onClick={() => sendReviewed(review)}>
              <ButtonFeedback state={posting ? 'pending' : null}>{t('chat.sharedPage.draft.send')}</ButtonFeedback>
            </Button>
            <Button type="button" size="sm" variant="ghost" disabled={posting} onClick={edit}>{t('chat.sharedPage.draft.edit')}</Button>
          </div>
        </div>
      ) : null}
      {dialog}
    </div>
  );
}

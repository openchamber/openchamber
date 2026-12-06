import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { toast } from '@/components/ui';
import { BusyDots } from '@/components/ui/busy-dots';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { isVSCodeRuntime } from '@/lib/desktop';
import { useI18n } from '@/lib/i18n';
import type { ToolPart } from '@/lib/opencode/model';
import {
  fetchSharePageGroup,
  fetchSharePagePreview,
  isSharingTurnedOff,
  postSharePageDocument,
  sendSharePageMessage,
  SharePageRequestError,
  type SharePageGroup,
  type SharePlanStep,
  type ShareRecipient,
} from '@/lib/share-pages/api';
import { useThemeSystem } from '@/contexts/useThemeSystem';
import { SHARE_VIEWER_SOURCE, shareSubmitMessageSchema, type ViewerMessage } from '@/share-document/protocol';
import { useRenderPageHtml } from '../message/parts/renderPageImages';
import { contactBundleRole } from './contactBundleRole';
import { RecipientRow } from './RecipientRow';
import { useWaitingAnswersStore } from './waitingAnswersStore';
import { buildSharePageDocument, sharePageContent, type SharedPage } from './shareDocument';
import { useSharePageGroup } from './useSharePageGroup';

export function SharedPageCard({ part, page, plainPage }: {
  part: ToolPart;
  page: SharedPage;
  plainPage: React.ReactNode;
}) {
  const { t } = useI18n();
  const available = !isVSCodeRuntime();
  const state = useSharePageGroup(part.sessionID, part.callID, available);
  const group = state.group;
  const title = page.title || group?.title || t('chat.htmlRender.untitled');

  if (state.turnedOff) {
    return (
      <>
        {plainPage}
        <p className="mb-2 text-[0.8125rem] text-muted-foreground">{state.sentBeforeTurnedOff ? t('chat.sharePage.turnedOffAfterSend') : t('chat.sharePage.turnedOff')}</p>
      </>
    );
  }

  const drafting = group?.kind === 'message' && group.recipients.some((recipient) => recipient.status === 'draft');
  const recipients = group ? (
    <ul className="mt-2.5 flex flex-col gap-2">
      {group.recipients.map((recipient) => (
        <CardRecipientRow
          key={recipient.recipientId}
          part={part}
          page={page}
          group={group}
          recipient={recipient}
          onGroup={state.accept}
          reload={state.reload}
          onTurnedOff={state.turnOff}
        />
      ))}
    </ul>
  ) : null;

  return (
    <div data-component="shared-page" className="my-2 oc-tile rounded-xl px-3 py-2.5">
      <div className="flex min-w-0 items-center gap-2">
        <Icon name="send-plane" className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 truncate typography-ui-label text-foreground" dir="auto">{title}</span>
        {group?.documentState === 'ready' ? <PreviewButton part={part} title={title} group={group} onTurnedOff={state.turnOff} /> : null}
      </div>
      {group?.kind === 'message' ? (drafting ? null : <p dir="auto" className="mt-1.5 line-clamp-6 whitespace-pre-wrap text-[0.8125rem] text-foreground oc-ui-start-align">{group.message}</p>)
        : group?.kind === 'plan' && group.plan ? <PlanPreview steps={group.plan} />
          : <SharedPageSummary page={page} summary={group?.summary ?? page.share.summary ?? null} />}

      {!available ? (
        <p className="mt-2 text-[0.8125rem] text-muted-foreground">{t('chat.sharePage.unavailable')}</p>
      ) : group && drafting ? (
        <MessageDraft key={part.callID} part={part} group={group} onGroup={state.accept} onTurnedOff={state.turnOff}>{recipients}</MessageDraft>
      ) : group ? (
        <>
          {group.documentState === 'preparing' ? <DocumentUpload part={part} page={page} group={group} onUploaded={state.accept} onTurnedOff={state.turnOff} /> : null}
          {recipients}
        </>
      ) : (
        <p className="mt-2 flex items-center gap-2 text-[0.8125rem] text-muted-foreground">
          {state.missing ? t('chat.sharePage.missing')
            : state.error ? (
              <>
                <span>{t('chat.sharePage.loadFailed')}</span>
                <Button type="button" size="xs" variant="ghost" onClick={() => { void state.reload(); }}>{t('chat.sharePage.retry')}</Button>
              </>
            )
              : <>{t('chat.sharePage.loading')}<BusyDots /></>}
        </p>
      )}
    </div>
  );
}

function MessageDraft({ part, group, onGroup, onTurnedOff, children }: {
  part: ToolPart;
  group: SharePageGroup;
  onGroup: (group: SharePageGroup) => void;
  onTurnedOff: (error?: Error) => void;
  children: React.ReactNode;
}) {
  const { t } = useI18n();
  const [text, setText] = React.useState(group.message ?? '');
  const [busy, setBusy] = React.useState(false);
  const send = async () => {
    setBusy(true);
    try {
      onGroup(await sendSharePageMessage(part.sessionID, part.callID, text.trim()));
    } catch (error) {
      if (error instanceof Error && isSharingTurnedOff(error)) onTurnedOff(error);
      else toast.error(t('chat.sharePage.message.sendFailed'), { description: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Textarea
        className="mt-2"
        value={text}
        rows={4}
        maxLength={MAX_MESSAGE_LENGTH}
        disabled={busy}
        aria-label={t('chat.sharePage.message.label')}
        onChange={(event) => setText(event.target.value)}
      />
      {children}
      <div className="mt-2.5 flex items-center gap-2">
        <Button type="button" size="sm" disabled={busy || !text.trim()} onClick={() => { void send(); }}>
          {busy ? <Spinner className="size-3.5" aria-hidden /> : <Icon name="send-plane" className="size-3.5" />}
          {t('chat.sharePage.message.send')}
        </Button>
        <span className="text-[0.8125rem] text-muted-foreground">{t('chat.sharePage.message.draftNote')}</span>
      </div>
    </>
  );
}

const MAX_MESSAGE_LENGTH = 20_000;

function PlanPreview({ steps }: { steps: SharePlanStep[] }) {
  return (
    <ol className="mt-1.5 flex flex-col gap-0.5 text-[0.8125rem] text-foreground">
      {steps.map((step, index) => {
        const line = (
          <>
            <span className="shrink-0 tabular-nums text-muted-foreground">{index + 1}.</span>
            <span dir="auto" className="min-w-0 truncate oc-ui-start-align">{step.title}</span>
          </>
        );
        return (
          <li key={step.id} className="min-w-0">
            {step.detail ? (
              <details className="group min-w-0">
                <summary className="flex min-w-0 cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden">
                  {line}
                  <Icon name="arrow-down-s" className="size-3.5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
                </summary>
                <p dir="auto" className="ms-5 mt-0.5 line-clamp-6 whitespace-pre-wrap text-muted-foreground oc-ui-start-align">{step.detail}</p>
              </details>
            ) : <div className="flex min-w-0 gap-2">{line}</div>}
          </li>
        );
      })}
    </ol>
  );
}

function SharedPageSummary({ page, summary }: { page: SharedPage; summary: string | null }) {
  const questions = useSharePageQuestions(page.ui);
  if (page.ui) {
    if (!questions?.length) return null;
    return (
      <ul className="mt-1.5 flex flex-col gap-0.5 text-[0.8125rem] text-foreground">
        {questions.map((question, index) => (
          <li key={index} className="flex min-w-0 gap-2">
            <span aria-hidden className="text-muted-foreground">•</span>
            <span dir="auto" className="min-w-0 oc-ui-start-align">{question}</span>
          </li>
        ))}
      </ul>
    );
  }
  return summary ? <p dir="auto" className="mt-1 text-sm text-muted-foreground">{summary}</p> : null;
}

function useSharePageQuestions(source: string | undefined): string[] | null {
  const [questions, setQuestions] = React.useState<{ source: string; list: string[] } | null>(null);
  React.useEffect(() => {
    if (!source) return;
    let live = true;
    void import('./questions').then(({ sharePageQuestions }) => {
      if (live) setQuestions({ source, list: sharePageQuestions(source) });
    });
    return () => { live = false; };
  }, [source]);
  return questions && questions.source === source ? questions.list : null;
}

const uploads = new Map<string, Promise<SharePageGroup>>();

function uploadDocument(part: ToolPart, page: SharedPage, group: SharePageGroup, html: string | null): Promise<SharePageGroup> {
  const key = `${part.sessionID}\n${part.callID}`;
  let upload = uploads.get(key);
  if (!upload) {
    const content = sharePageContent(page, group, html ?? '');
    const document = html === null ? Promise.resolve('') : buildSharePageDocument(content.data);
    upload = document
      .then((built) => postSharePageDocument(part.sessionID, part.callID, { html: built, title: page.title || group.title, source: content.source }))
      .catch((error) => {
        if (error instanceof SharePageRequestError && error.status === 409) return fetchSharePageGroup(part.sessionID, part.callID);
        throw error;
      })
      .finally(() => uploads.delete(key));
    uploads.set(key, upload);
  }
  return upload;
}

function WithPageHtml({ part, page, children }: { part: ToolPart; page: SharedPage; children: (html: string) => React.ReactNode }) {
  const html = useRenderPageHtml(part, page.html);
  return html === null ? null : <>{children(html)}</>;
}

function DocumentUpload({ part, page, group, onUploaded, onTurnedOff }: {
  part: ToolPart;
  page: SharedPage;
  group: SharePageGroup;
  onUploaded: (group: SharePageGroup) => void;
  onTurnedOff: (error?: Error) => void;
}) {
  const { t } = useI18n();
  const [failed, setFailed] = React.useState<string | null>(null);
  const [attempt, setAttempt] = React.useState(0);
  return (
    <div className="mt-2 flex min-w-0 items-center gap-2 text-[0.8125rem] text-muted-foreground">
      {failed === null ? (
        <>
          <Spinner className="size-3.5" aria-hidden />
          <span>{t('chat.sharePage.preparing')}<BusyDots /></span>
          <WithPageHtml part={part} page={page}>
            {(html) => (
              <UploadOnce
                key={attempt}
                run={() => uploadDocument(part, page, group, html)}
                onDone={onUploaded}
                onFailed={(error) => { if (isSharingTurnedOff(error)) onTurnedOff(error); else setFailed(error.message); }}
              />
            )}
          </WithPageHtml>
        </>
      ) : (
        <>
          <Icon name="error-warning" className="size-3.5 shrink-0 text-[var(--status-error)]" />
          <span className="min-w-0 truncate text-[var(--status-error)]" title={failed}>{t('chat.sharePage.prepareFailed')}</span>
          <Button type="button" size="xs" variant="ghost" onClick={() => { setFailed(null); setAttempt((value) => value + 1); }}>
            {t('chat.sharePage.retry')}
          </Button>
        </>
      )}
    </div>
  );
}

function UploadOnce({ run, onDone, onFailed }: {
  run: () => Promise<SharePageGroup>;
  onDone: (group: SharePageGroup) => void;
  onFailed: (error: Error) => void;
}) {
  const started = React.useRef(false);
  React.useEffect(() => {
    if (started.current) return;
    started.current = true;
    run().then(onDone, (error) => onFailed(error instanceof Error ? error : new Error(String(error))));
  }, [onDone, onFailed, run]);
  return null;
}

function CardRecipientRow({ part, page, group, recipient, onGroup, reload, onTurnedOff }: {
  part: ToolPart;
  page: SharedPage;
  group: SharePageGroup;
  recipient: ShareRecipient;
  onGroup: (group: SharePageGroup) => void;
  reload: () => Promise<void>;
  onTurnedOff: (error?: Error) => void;
}) {
  const { t } = useI18n();
  const [retrying, setRetrying] = React.useState(false);
  const waiting = useWaitingAnswersStore((state) => state.pages);
  const bundle = contactBundleRole(waiting, part.sessionID, { callId: part.callID, recipientId: recipient.recipientId, status: recipient.status, confirm: recipient.confirm });
  return (
    <RecipientRow
      sessionId={part.sessionID}
      callId={part.callID}
      recipient={{ ...recipient, expiresAt: recipient.expiresAt ?? group.expiresAt }}
      documentReady={group.documentState === 'ready'}
      bundle={bundle}
      onGroup={onGroup}
      reload={reload}
      onTurnedOff={onTurnedOff}
    >
      {recipient.status === 'failed' && group.documentState === 'ready' ? (
        <div className="mt-1.5 flex items-center gap-1.5">
          {retrying ? (
            <UploadOnce
              run={() => uploadDocument(part, page, group, null)}
              onDone={(next) => { setRetrying(false); onGroup(next); }}
              onFailed={(error) => {
                setRetrying(false);
                if (isSharingTurnedOff(error)) onTurnedOff(error);
                else toast.error(t('chat.sharePage.prepareFailed'), { description: error.message });
              }}
            />
          ) : null}
          <Button type="button" size="sm" variant="outline" disabled={retrying} onClick={() => setRetrying(true)}>
            {retrying ? <Spinner className="size-3.5" aria-hidden /> : <Icon name="restart" className="size-3.5" />}
            {t('chat.sharePage.retry')}
          </Button>
        </div>
      ) : null}
    </RecipientRow>
  );
}

function PreviewButton({ part, title, group, onTurnedOff }: { part: ToolPart; title: string; group: SharePageGroup; onTurnedOff: (error?: Error) => void }) {
  const { t, locale } = useI18n();
  const [html, setHtml] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const open = async () => {
    setLoading(true);
    try {
      setHtml(await fetchSharePagePreview(part.sessionID, part.callID));
    } catch (error) {
      if (error instanceof Error && isSharingTurnedOff(error)) onTurnedOff(error);
      else toast.error(t('chat.sharePage.openFailed'), { description: error instanceof Error ? error.message : String(error) });
    } finally {
      setLoading(false);
    }
  };
  return (
    <>
      <Button type="button" size="sm" variant="ghost" className="ms-auto" disabled={loading} onClick={() => { void open(); }}>
        {loading ? <Spinner className="size-3.5" aria-hidden /> : <Icon name="eye" className="size-3.5" />}
        {t('chat.sharePage.open')}
      </Button>
      <Dialog open={html !== null} onOpenChange={(next) => { if (!next) setHtml(null); }}>
        <DialogContent className="max-w-[min(72rem,100%)] gap-0 overflow-hidden bg-background p-0">
          <DialogTitle className="truncate px-5 py-4 pe-12" dir="auto">{title}</DialogTitle>
          {html !== null ? (
            <SharePreviewFrame
              html={html}
              title={title}
              wantsAnswer={group.expectAnswer}
              locale={locale}
              refusal={t('chat.sharePage.preview.noSend')}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}

function SharePreviewFrame({ html, title, wantsAnswer, locale, refusal }: {
  html: string;
  title: string;
  wantsAnswer: boolean;
  locale: string;
  refusal: string;
}) {
  const frameRef = React.useRef<HTMLIFrameElement>(null);
  const { currentTheme } = useThemeSystem();
  const reply = React.useCallback((message: ViewerMessage) => {
    // external: https://developer.mozilla.org/en-US/docs/Web/API/Window/postMessage Opaque-origin frames require "*" as the target origin.
    frameRef.current?.contentWindow?.postMessage(message, '*');
  }, []);
  React.useEffect(() => {
    const handle = (event: MessageEvent) => {
      if (event.source !== frameRef.current?.contentWindow) return;
      if (!shareSubmitMessageSchema.safeParse(event.data).success) return;
      reply({ source: SHARE_VIEWER_SOURCE, type: 'submit-result', ok: false, error: refusal });
      toast.info(refusal);
    };
    window.addEventListener('message', handle);
    return () => window.removeEventListener('message', handle);
  }, [refusal, reply]);
  return (
    <iframe
      ref={frameRef}
      title={title}
      srcDoc={html}
      sandbox="allow-scripts allow-forms"
      onLoad={() => reply({ source: SHARE_VIEWER_SOURCE, type: 'init', wantsAnswer, locale })}
      className="block h-[min(75vh,48rem)] w-full border-0"
      style={{ colorScheme: currentTheme.metadata.variant }}
    />
  );
}

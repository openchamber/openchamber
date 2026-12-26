import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { toast } from '@/components/ui';
import { BusyDots } from '@/components/ui/busy-dots';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { isVSCodeRuntime } from '@/lib/desktop';
import { useI18n } from '@/lib/i18n';
import type { ToolPart } from '@/lib/opencode/model';
import { captureRuntimeInstance, getRuntimeKey } from '@/lib/runtime-switch';
import {
  fetchSharePageGroup,
  isSharingTurnedOff,
  postSharePageDocument,
  sendSharePageMessage,
  SharePageRequestError,
  type SharePageGroup,
  type SharePlanStep,
  type ShareRecipient,
} from '@/lib/share-pages/api';
import { useOpenSharedPage } from './pageRoute';
import { useRenderPageHtml, useRenderPageHtmlInDirectory } from '../message/parts/renderPageImages';
import { ProseTextarea } from '@/components/ui/prose-field';
import { readSentPageSource, type SentPageSource } from './sent/readSentPageSource';
import { RecipientRow } from './RecipientRow';
import { buildSharePageDocument, sharePageContent, type SharedPage } from './shareDocument';
import { useSharePageGroup } from './useSharePageGroup';

export function SharedPageCard({ part, page, plainPage }: {
  part: ToolPart;
  page: SharedPage;
  plainPage: React.ReactNode;
}) {
  const { t } = useI18n();
  const available = !isVSCodeRuntime();
  const open = useOpenSharedPage();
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

  return (
    <div data-component="shared-page" className="my-2 oc-tile rounded-xl px-3 py-2.5">
      <div className="flex min-w-0 items-center gap-2">
        <Icon name="send-plane" className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 truncate typography-ui-label text-foreground" dir="auto">{title}</span>
        {group ? (
          <Button type="button" size="sm" variant="ghost" className="ms-auto pointer-coarse:min-h-9" onClick={() => open({ kind: 'sent', sessionId: part.sessionID, callId: part.callID }, title)}>
            <Icon name="eye" className="size-3.5" />
            {t('chat.sharePage.open')}
          </Button>
        ) : null}
      </div>
      {group?.kind === 'message' ? (drafting ? null : <p dir="auto" className="mt-1.5 line-clamp-6 whitespace-pre-wrap text-[0.8125rem] text-foreground oc-ui-start-align">{group.message}</p>)
        : group?.kind === 'plan' && group.plan ? <PlanPreview steps={group.plan} />
          : <SharedPageSummary page={page} summary={group?.summary ?? page.share.summary ?? null} />}

      {!available ? (
        <p className="mt-2 text-[0.8125rem] text-muted-foreground">{t('chat.sharePage.unavailable')}</p>
      ) : group ? (
        <ShareDelivery part={part} page={page} group={group} state={state} />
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

type ShareCall = Pick<ToolPart, 'sessionID' | 'callID'>;

export function ShareDelivery({ part, page, group, state, viewer = false }: {
  part: ToolPart | ShareCall;
  page: SharedPage;
  group: SharePageGroup;
  state: ReturnType<typeof useSharePageGroup>;
  viewer?: boolean;
}) {
  const recipients = (
    <ul className="mt-2.5 flex flex-col gap-2">
      {group.recipients.map((recipient) => (
        <CardRecipientRow
          key={recipient.recipientId}
          part={part}
          page={page}
          group={group}
          viewer={viewer}
          recipient={recipient}
          onGroup={state.accept}
          reload={state.reload}
          onTurnedOff={state.turnOff}
        />
      ))}
    </ul>
  );
  if (group.kind === 'message' && group.recipients.some((recipient) => recipient.status === 'draft')) {
    return <MessageDraft key={part.callID} part={part} group={group} onGroup={state.accept} onTurnedOff={state.turnOff}>{recipients}</MessageDraft>;
  }
  return (
    <>
      {group.documentState === 'preparing' && group.recipients.some(({ status }) => status === 'preparing' || status === 'failed') ? (
        <DocumentUpload key={part.callID} part={part} page={page} group={group} onUploaded={state.accept} onTurnedOff={state.turnOff} />
      ) : null}
      {recipients}
    </>
  );
}

function MessageDraft({ part, group, onGroup, onTurnedOff, children }: {
  part: ShareCall;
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
      <ProseTextarea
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
        <Button type="button" size="sm" disabled={busy || !text.trim()} aria-busy={busy} onClick={() => { void send(); }}>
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
                <summary className="group/summary flex min-w-0 cursor-pointer list-none items-center gap-2 rounded-sm [&::-webkit-details-marker]:hidden">
                  {line}
                  <Icon name="arrow-down-s" className="size-3.5 shrink-0 text-muted-foreground transition-[color,transform] group-open:rotate-180 group-hover/summary:text-foreground motion-reduce:transition-none" />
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

function uploadDocument(part: ShareCall, page: SharedPage, group: SharePageGroup, html: string | null): Promise<SharePageGroup> {
  const key = `${getRuntimeKey()}\n${part.sessionID}\n${part.callID}`;
  let upload = uploads.get(key);
  if (!upload) {
    const isCurrent = captureRuntimeInstance();
    const content = sharePageContent(page, group, html ?? '');
    const document = html === null ? Promise.resolve('') : buildSharePageDocument(content.data);
    upload = document
      .then((built) => {
        if (!isCurrent()) throw new Error('Runtime changed');
        return postSharePageDocument(part.sessionID, part.callID, { html: built, title: page.title || group.title, source: content.source });
      })
      .catch((error) => {
        if (isCurrent() && error instanceof SharePageRequestError && error.status === 409) return fetchSharePageGroup(part.sessionID, part.callID);
        throw error;
      })
      .finally(() => uploads.delete(key));
    uploads.set(key, upload);
  }
  return upload;
}

function WithCallHtml({ part, page, children }: { part: ToolPart; page: SharedPage; children: (html: string) => React.ReactNode }) {
  const html = useRenderPageHtml(part, page.html);
  return html === null ? null : <>{children(html)}</>;
}

function RecoveredPage({ source, children }: { source: SentPageSource; children: (html: string) => React.ReactNode }) {
  const html = useRenderPageHtmlInDirectory(source.part, source.page.html, source.directory);
  return html === null ? null : <>{children(html)}</>;
}

function DocumentUpload({ part, page, group, onUploaded, onTurnedOff }: {
  part: ToolPart | ShareCall;
  page: SharedPage;
  group: SharePageGroup;
  onUploaded: (group: SharePageGroup) => void;
  onTurnedOff: (error?: Error) => void;
}) {
  const { t } = useI18n();
  const [failed, setFailed] = React.useState<'source' | Error | null>(null);
  const [attempt, setAttempt] = React.useState(0);
  const [source, setSource] = React.useState<SentPageSource | null>(null);
  const recover = !('type' in part) && group.kind !== 'message' && group.kind !== 'plan';
  const { sessionID, callID } = part;
  React.useEffect(() => {
    if (!recover || source) return;
    let live = true;
    const current = captureRuntimeInstance();
    const active = () => live && current();
    void readSentPageSource(sessionID, callID, active).then((value) => {
      if (active()) setSource(value);
    }, () => {
      if (active()) setFailed('source');
    });
    return () => { live = false; };
  }, [attempt, callID, recover, sessionID, source]);
  const upload = (html: string) => (
    <UploadOnce
      key={attempt}
      run={() => uploadDocument(part, source?.page ?? page, group, html)}
      onDone={onUploaded}
      onFailed={(error) => { if (isSharingTurnedOff(error)) onTurnedOff(error); else setFailed(error); }}
    />
  );
  return (
    <div className="mt-2 flex min-w-0 items-center gap-2 text-[0.8125rem] text-muted-foreground">
      {failed === null ? (
        <>
          <Spinner className="size-3.5" aria-hidden />
          <span>{t('chat.sharePage.preparing')}<BusyDots /></span>
          {'type' in part ? <WithCallHtml part={part} page={page}>{upload}</WithCallHtml>
            : source ? <RecoveredPage source={source}>{upload}</RecoveredPage>
              : recover ? null : upload('')}
        </>
      ) : (
        <>
          <Icon name="error-warning" className="size-3.5 shrink-0 text-[var(--status-error)]" />
          <span className="min-w-0 text-[var(--status-error)]" title={failed === 'source' ? undefined : failed.message}>{t(failed === 'source' ? 'chat.sharePage.sourceUnavailable' : 'chat.sharePage.prepareFailed')}</span>
          <Button type="button" size="xs" variant="ghost" className="pointer-coarse:min-h-9" onClick={() => { setFailed(null); setAttempt((value) => value + 1); }}>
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

function CardRecipientRow({ part, page, group, recipient, onGroup, reload, onTurnedOff, viewer }: {
  part: ShareCall;
  viewer: boolean;
  page: SharedPage;
  group: SharePageGroup;
  recipient: ShareRecipient;
  onGroup: (group: SharePageGroup) => void;
  reload: () => Promise<void>;
  onTurnedOff: (error?: Error) => void;
}) {
  const { t } = useI18n();
  const [retrying, setRetrying] = React.useState(false);
  return (
    <RecipientRow
      sessionId={part.sessionID}
      callId={part.callID}
      recipient={{ ...recipient, expiresAt: recipient.expiresAt ?? group.expiresAt }}
      documentReady={group.documentState === 'ready'}
      viewer={viewer}
      dismissable={viewer && group.expectAnswer}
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
          <Button type="button" size="sm" variant="outline" disabled={retrying} aria-busy={retrying} onClick={() => setRetrying(true)}>
            {retrying ? <Spinner className="size-3.5" aria-hidden /> : <Icon name="restart" className="size-3.5" />}
            {t('chat.sharePage.retry')}
          </Button>
        </div>
      ) : null}
    </RecipientRow>
  );
}

import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { toast } from '@/components/ui';
import { BusyDots } from '@/components/ui/busy-dots';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';
import { isVSCodeRuntime } from '@/lib/desktop';
import { useI18n } from '@/lib/i18n';
import type { RenderedPageShare } from '@/lib/opencode/tools';
import type { ToolPart } from '@/lib/opencode/model';
import {
  fetchSharePageGroup,
  fetchSharePagePreview,
  isSharingTurnedOff,
  postSharePageDocument,
  SharePageRequestError,
  type SharePageGroup,
  type SharePageSource,
  type ShareRecipient,
} from '@/lib/share-pages/api';
import { useThemeSystem } from '@/contexts/useThemeSystem';
import { SHARE_VIEWER_SOURCE, shareSubmitMessageSchema, type ViewerMessage } from '@/share-document/protocol';
import { useRenderPageHtml } from '../message/parts/renderPageImages';
import { RecipientRow } from './RecipientRow';
import { buildSharePageDocument } from './shareDocument';
import { useSharePageGroup } from './useSharePageGroup';

type SharedPage = { html: string; ui?: string; title: string; share: RenderedPageShare };

export function SharedPageCard({ part, page, plainPage }: {
  part: ToolPart;
  page: SharedPage;
  plainPage: React.ReactNode;
}) {
  const { t } = useI18n();
  const title = page.title || t('chat.htmlRender.untitled');
  const available = !isVSCodeRuntime();
  const state = useSharePageGroup(part.sessionID, part.callID, available);
  const group = state.group;

  if (state.turnedOff) {
    return (
      <>
        {plainPage}
        <p className="mb-2 text-[0.8125rem] text-muted-foreground">{t('chat.sharePage.turnedOff')}</p>
      </>
    );
  }

  return (
    <div data-component="shared-page" className="my-2 oc-tile rounded-xl px-3 py-2.5">
      <div className="flex min-w-0 items-center gap-2">
        <Icon name="send-plane" className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 truncate typography-ui-label text-foreground" dir="auto">{title}</span>
        {group?.documentState === 'ready' ? <PreviewButton part={part} title={title} group={group} onTurnedOff={state.turnOff} /> : null}
      </div>
      <SharedPageSummary page={page} summary={group?.summary ?? page.share.summary ?? null} />

      {!available ? (
        <p className="mt-2 text-[0.8125rem] text-muted-foreground">{t('chat.sharePage.unavailable')}</p>
      ) : group ? (
        <>
          {group.documentState === 'preparing' ? <DocumentUpload part={part} page={page} onUploaded={state.accept} onTurnedOff={state.turnOff} /> : null}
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

const sharePageSource = (page: SharedPage): SharePageSource => (page.ui
  ? { format: 'ui', text: page.ui, summary: page.share.summary ?? null }
  : { format: 'html', text: page.html, summary: page.share.summary ?? null });

const uploads = new Map<string, Promise<SharePageGroup>>();

function uploadDocument(part: ToolPart, page: SharedPage, html: string | null): Promise<SharePageGroup> {
  const key = `${part.sessionID}\n${part.callID}`;
  let upload = uploads.get(key);
  if (!upload) {
    const document = html === null ? Promise.resolve('') : buildSharePageDocument({ ui: page.ui, html, title: page.title, expectAnswer: page.share.expectAnswer !== false });
    upload = document
      .then((built) => postSharePageDocument(part.sessionID, part.callID, { html: built, title: page.title, source: sharePageSource(page) }))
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
  const html = useRenderPageHtml(part, page.ui ? '' : page.html);
  return html === null ? null : <>{children(html)}</>;
}

function DocumentUpload({ part, page, onUploaded, onTurnedOff }: {
  part: ToolPart;
  page: SharedPage;
  onUploaded: (group: SharePageGroup) => void;
  onTurnedOff: () => void;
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
                run={() => uploadDocument(part, page, html)}
                onDone={onUploaded}
                onFailed={(error) => { if (isSharingTurnedOff(error)) onTurnedOff(); else setFailed(error.message); }}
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
  onTurnedOff: () => void;
}) {
  const { t } = useI18n();
  const [retrying, setRetrying] = React.useState(false);
  return (
    <RecipientRow
      sessionId={part.sessionID}
      callId={part.callID}
      recipient={{ ...recipient, expiresAt: recipient.expiresAt ?? group.expiresAt }}
      documentReady={group.documentState === 'ready'}
      onGroup={onGroup}
      reload={reload}
      onTurnedOff={onTurnedOff}
    >
      {recipient.status === 'failed' && group.documentState === 'ready' ? (
        <div className="mt-1.5 flex items-center gap-1.5">
          {retrying ? (
            <UploadOnce
              run={() => uploadDocument(part, page, null)}
              onDone={(next) => { setRetrying(false); onGroup(next); }}
              onFailed={(error) => {
                setRetrying(false);
                if (isSharingTurnedOff(error)) onTurnedOff();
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

function PreviewButton({ part, title, group, onTurnedOff }: { part: ToolPart; title: string; group: SharePageGroup; onTurnedOff: () => void }) {
  const { t, locale } = useI18n();
  const [html, setHtml] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const open = async () => {
    setLoading(true);
    try {
      setHtml(await fetchSharePagePreview(part.sessionID, part.callID));
    } catch (error) {
      if (error instanceof Error && isSharingTurnedOff(error)) onTurnedOff();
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

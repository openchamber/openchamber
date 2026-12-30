import React from 'react';

import { toast } from '@/components/ui';
import { ToolbarTooltipButton } from '@/components/ui/action-toolbar';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';
import { useFrameAnnotation } from '@/components/browser/useFrameAnnotation';
import { useEffectiveDirectory } from '@/hooks/useEffectiveDirectory';
import type { BrowserAnnotationPayload } from '@/lib/browser/contract';
import { isVSCodeRuntime } from '@/lib/desktop';
import { lazyWithChunkRecovery } from '@/lib/chunkLoadRecovery';
import { useI18n } from '@/lib/i18n';
import { createMeasuredHeights } from '@/lib/measuredHeights';
import { pictureDisplayName } from '@/lib/pictureActions';
import { opaqueSurface } from '@/lib/theme/transparency';
import { cn } from '@/lib/utils';
import { useUIStore } from '@/stores/useUIStore';
import type { ToolPart } from '@/lib/opencode/model';
import { renderedPage, type RenderedPageAsk } from '@/lib/opencode/tools';
import { answerRenderedPage } from '@/lib/renderPageAnswer';
import { openExternalUrl } from '@/lib/url';
import type { ChatQuoteAnchor } from '@/lib/chatQuoteAnchor';
import { useConfigStore } from '@/stores/useConfigStore';
import { dispatchFrameScroll, dispatchPageWaiting } from '@/components/chat/lib/scroll/timelineScrollIntent';
import { useChatSurfaceMode } from '@/components/chat/useChatSurfaceMode';
import { dispatchFrameSelection, frameRectInApp } from '../frameSelection';
import {
    clearOtherPageSelections,
    emitPageMarkClick,
    getPageMarks,
    registerPageFrame,
    subscribePageMarks,
    type PageFrameHandle,
} from '../pageQuoteBridge';
import { TextSelectionMenu } from '../TextSelectionMenu';
import {
    HTML_RENDER_MIN_HEIGHT,
    buildHtmlRenderDocument,
    clampHtmlRenderHeight,
    htmlRenderAnswerStateMessage,
    htmlRenderClearSelectionMessage,
    htmlRenderFileName,
    htmlRenderMarksMessage,
    htmlRenderPointerMessage,
    htmlRenderReportSizeMessage,
    htmlRenderRevealMessage,
    htmlRenderSubmitReply,
    htmlRenderThemeMessage,
    isHtmlRenderOpenImageMessage,
    readHtmlRenderFrameMessage,
    type HtmlRenderAnswerState,
    type HtmlRenderImage,
    type HtmlRenderSubmission,
    withPageNote,
} from './htmlRender';
import type { ShowToolPopup, ToolPopupContent } from '../types';
import { pageAnswerSummary } from '../../uiBlocks/answer';
import { NoteOnlyButton, NoteToggle, ShortTextarea } from '../../uiBlocks/NoteField';
import { useRenderPageHtml } from './renderPageImages';
import { saveFile } from './saveFile';
import { useHtmlRenderTheme } from './useHtmlRenderTheme';
import { DeclinePageButton } from './DeclinePageButton';
import { usePageDecline } from './usePageDecline';
import { isChatActionUnavailable, useChatActionUnavailable } from '@/components/connection/connectionRecovery';
import { pageBlocksTurn, usePageAsk } from './usePageAsk';
import { PageAskStatus } from './PageAskStatus';
import { UiPageFrame } from './UiPageFrame';
import { SharedPageCard } from '../../sharePages/SharedPageCard';

const pageHeights = createMeasuredHeights('openchamber.page-heights.v1');

const ToolOutputDialog = lazyWithChunkRecovery(() => import('../ToolOutputDialog'));
const CLOSED_IMAGE_POPUP: ToolPopupContent = { open: false, title: '', content: '' };

const RENDER_IMAGE_EXT_BY_MIME = new Map<string, { expected: string; allowed: readonly string[] }>([
    ['image/png', { expected: 'png', allowed: ['png'] }],
    ['image/jpeg', { expected: 'jpg', allowed: ['jpg', 'jpeg'] }],
    ['image/gif', { expected: 'gif', allowed: ['gif'] }],
    ['image/webp', { expected: 'webp', allowed: ['webp'] }],
    ['image/avif', { expected: 'avif', allowed: ['avif'] }],
]);

const renderImageMimeType = (src: string): string => {
    const match = /^data:(image\/(?:png|jpe?g|gif|webp|avif));base64,/i.exec(src);
    const raw = match?.[1]?.toLowerCase();
    if (!raw) return 'image/png';
    return raw === 'image/jpg' ? 'image/jpeg' : raw;
};

const RENDER_IMAGE_MAX_NAME_LENGTH = 120;

const sanitizeRenderImageFilename = (title: string | undefined, mimeType: string): string | undefined => {
    if (!title || !pictureDisplayName(title)) return undefined;
    const stripped = title
        .replace(/[\p{Cc}\p{Cf}]+/gu, '')
        .replace(/[\\/:*?"<>|]+/g, ' ')
        .replace(/\s+/g, ' ')
        .replace(/[\s…]+$/g, '')
        .trim();
    const cleaned = pictureDisplayName(stripped)?.replace(/[\s…]+$/g, '').trim();
    if (!cleaned) return undefined;
    const rule = RENDER_IMAGE_EXT_BY_MIME.get(mimeType);
    if (!rule) return cleaned;
    const trailing = /\.([A-Za-z0-9]{1,5})$/.exec(cleaned);
    if (!trailing || rule.allowed.includes(trailing[1].toLowerCase())) {
        return cleaned;
    }
    const suffix = `.${rule.expected}`;
    const stem = cleaned.slice(0, RENDER_IMAGE_MAX_NAME_LENGTH - suffix.length).replace(/[\s.…]+$/g, '').trim();
    return stem ? `${stem}${suffix}` : undefined;
};

function renderPageImagePopup(images: readonly HtmlRenderImage[], index: number, pageTitle: string): ToolPopupContent | null {
    const gallery = images.map((item) => {
        const mimeType = renderImageMimeType(item.src);
        return {
            url: item.src,
            mimeType,
            filename: sanitizeRenderImageFilename(item.title, mimeType),
        };
    });
    const selected = gallery[index];
    if (!selected) return null;
    return {
        open: true,
        title: pageTitle,
        content: '',
        metadata: { tool: 'html-render-image-preview', filename: selected.filename },
        image: {
            url: selected.url,
            mimeType: selected.mimeType,
            filename: selected.filename,
            gallery,
            index,
        },
    };
}

const NO_ANSWER: HtmlRenderAnswerState = { waiting: false, answer: null };
const NO_RECT = { top: 0, left: 0, width: 0, height: 0 };

interface HtmlRenderDocumentProps {
    partId: string;
    html: string;
    title: string;
    className?: string;
    style?: React.CSSProperties;
    contained?: boolean;
    answerState?: HtmlRenderAnswerState;
    onSubmit?: (submission: HtmlRenderSubmission) => Promise<void>;
    onDecline?: () => Promise<boolean>;
    onDeclinePlaced?: (placed: boolean) => void;
    onScriptError?: (errors: string[]) => void;
    onContentHeight?: (height: number) => void;
    /** The page tests a taller frame; without this it is shown like any other height. */
    onTryHeight?: (height: number) => void;
    onOpenImage?: (images: readonly HtmlRenderImage[], index: number) => void;
    frameRef?: React.RefObject<HTMLIFrameElement | null>;
}

function HtmlRenderDocument({
    partId, html, title, className, style, contained = false, answerState = NO_ANSWER, onSubmit, onDecline, onDeclinePlaced, onScriptError, onContentHeight, onTryHeight, onOpenImage, frameRef: outerFrameRef,
}: HtmlRenderDocumentProps) {
    const { t } = useI18n();
    const theme = useHtmlRenderTheme();
    const [initialTheme] = React.useState(theme);
    const [initialAnswerState] = React.useState(answerState);
    const [declineLabel] = React.useState(() => t('chat.htmlRender.decline'));
    const srcDoc = React.useMemo(
        () => buildHtmlRenderDocument(html, initialTheme, { contained, answerState: initialAnswerState, declineLabel }),
        [contained, declineLabel, html, initialAnswerState, initialTheme],
    );
    const frameRef = React.useRef<HTMLIFrameElement>(null);
    const setFrame = React.useCallback((node: HTMLIFrameElement | null) => {
        frameRef.current = node;
        if (outerFrameRef) outerFrameRef.current = node;
    }, [outerFrameRef]);
    const handleRef = React.useRef<PageFrameHandle | null>(null);
    const loadedRef = React.useRef(false);
    const pendingRevealRef = React.useRef<ChatQuoteAnchor | null>(null);

    const postState = React.useCallback(() => {
        frameRef.current?.contentWindow?.postMessage(htmlRenderThemeMessage(theme), '*');
        frameRef.current?.contentWindow?.postMessage(htmlRenderAnswerStateMessage(answerState), '*');
    }, [answerState, theme]);
    React.useEffect(postState, [postState]);

    const submitRef = React.useRef({ answerState, onSubmit, onDecline, onDeclinePlaced, onScriptError, onOpenImage });
    React.useLayoutEffect(() => {
        submitRef.current = { answerState, onSubmit, onDecline, onDeclinePlaced, onScriptError, onOpenImage };
    }, [answerState, onSubmit, onDecline, onDeclinePlaced, onScriptError, onOpenImage]);

    const postMarks = React.useCallback(() => {
        frameRef.current?.contentWindow?.postMessage(htmlRenderMarksMessage(getPageMarks(partId)), '*');
    }, [partId]);
    React.useEffect(() => {
        postMarks();
        return subscribePageMarks(partId, postMarks);
    }, [partId, postMarks]);

    const pointerOverRef = React.useRef(false);
    const postPointer = React.useCallback((over: boolean) => {
        pointerOverRef.current = over;
        frameRef.current?.contentWindow?.postMessage(htmlRenderPointerMessage(over), '*');
    }, []);

    const [shown, setShown] = React.useState(false);
    const handleLoad = React.useCallback(() => {
        setShown(true);
        loadedRef.current = true;
        postState();
        postMarks();
        if (pointerOverRef.current) postPointer(true);
        const pending = pendingRevealRef.current;
        pendingRevealRef.current = null;
        if (pending) frameRef.current?.contentWindow?.postMessage(htmlRenderRevealMessage(pending), '*');
    }, [postMarks, postPointer, postState]);

    React.useEffect(() => {
        const frame = frameRef.current;
        if (!frame) return;
        const handle: PageFrameHandle = {
            partId,
            reveal: (anchor) => {
                frame.scrollIntoView({ block: 'center', inline: 'nearest' });
                if (loadedRef.current) {
                    frame.contentWindow?.postMessage(htmlRenderRevealMessage(anchor), '*');
                } else {
                    pendingRevealRef.current = anchor;
                }
            },
            clearSelection: (dismiss = true) => {
                frame.contentWindow?.postMessage(htmlRenderClearSelectionMessage(), '*');
                dispatchFrameSelection(frame, { text: '', rect: NO_RECT, dismiss });
            },
        };
        handleRef.current = handle;
        const unregister = registerPageFrame(handle);
        return () => {
            unregister();
            handleRef.current = null;
        };
    }, [partId]);

    React.useEffect(() => {
        const handleMessage = (event: MessageEvent) => {
            const frame = frameRef.current;
            if (!frame || event.source !== frame.contentWindow) return;
            if (isHtmlRenderOpenImageMessage(event)) {
                if (frame.ownerDocument.activeElement !== frame || (navigator.userActivation && !navigator.userActivation.isActive)) {
                    return;
                }
            }
            const message = readHtmlRenderFrameMessage(event);
            if (message?.kind === 'size') {
                setShown(true);
                onContentHeight?.(message.height);
            }
            if (message?.kind === 'try-size') (onTryHeight ?? onContentHeight)?.(message.height);
            if (message?.kind === 'open-link') void openExternalUrl(message.url);
            if (message?.kind === 'open-image') {
                submitRef.current.onOpenImage?.(message.images, message.index);
            }
            if (message?.kind === 'scroll') dispatchFrameScroll(frame, message.direction);
            if (message?.kind === 'submit') {
                const reply = (error?: string) => frame.contentWindow?.postMessage(htmlRenderSubmitReply(message.id, error), '*');
                const { answerState: current, onSubmit: deliver } = submitRef.current;
                if (!deliver || !current.waiting) return reply('This page is not waiting for an answer');
                if (navigator.userActivation && !navigator.userActivation.isActive) return reply('openchamber.submit works only from a click');
                if (!message.submission.summary) return reply('summary is required: the choice in a few words');
                deliver(message.submission).then(() => reply(), (error) => reply(error instanceof Error ? error.message : String(error)));
            }
            if (message?.kind === 'decline') {
                const { answerState: current, onDecline: decline } = submitRef.current;
                if (!decline || !current.waiting || (navigator.userActivation && !navigator.userActivation.isActive)) {
                    frame.contentWindow?.postMessage(htmlRenderAnswerStateMessage(current), '*');
                } else {
                    void decline().then((declined) => {
                        if (!declined) {
                            frameRef.current?.contentWindow?.postMessage(htmlRenderAnswerStateMessage(submitRef.current.answerState), '*');
                        }
                    });
                }
            }
            if (message?.kind === 'decline-placed') submitRef.current.onDeclinePlaced?.(message.placed);
            if (message?.kind === 'script-error') submitRef.current.onScriptError?.(message.errors);
            if (message?.kind === 'selection') {
                const handle = handleRef.current;
                if (message.text || message.dismiss) {
                    window.getSelection()?.removeAllRanges();
                    if (handle) clearOtherPageSelections(handle, Boolean(message.text));
                }
                dispatchFrameSelection(frame, {
                    text: message.text,
                    rect: message.rect,
                    anchor: message.anchor ? { ...message.anchor, page: { partId } } : undefined,
                    clear: handle?.clearSelection,
                });
            }
            if (message?.kind === 'selection-escape') handleRef.current?.clearSelection();
            if (message?.kind === 'mark-click') {
                emitPageMarkClick({
                    partId,
                    markId: message.id,
                    measure: () => frameRectInApp(frame, message.rect),
                    portalTarget: frame.closest<HTMLElement>('[data-slot="dialog-content"]'),
                });
            }
        };
        window.addEventListener('message', handleMessage);
        // A hidden chat stops listening while its page stays loaded, so a height
        // sent meanwhile is lost and the page would not repeat it.
        frameRef.current?.contentWindow?.postMessage(htmlRenderReportSizeMessage(), '*');
        return () => window.removeEventListener('message', handleMessage);
    }, [onContentHeight, onTryHeight, partId]);

    return (
        <iframe
            ref={setFrame}
            title={title}
            srcDoc={srcDoc}
            sandbox="allow-scripts allow-forms"
            onLoad={handleLoad}
            onPointerEnter={() => postPointer(true)}
            onPointerLeave={() => postPointer(false)}
            className={className}
            style={{ ...style, colorScheme: theme.appearance, opacity: shown ? undefined : 0 }}
        />
    );
}

function FullscreenPage({ partId, messageId, html, title, initialHeight, answerState, onSubmit, onDecline, controls, isAnnotating }: {
    partId: string;
    messageId: string;
    html: string;
    title: string;
    initialHeight: number;
    answerState: HtmlRenderAnswerState;
    onSubmit: (submission: HtmlRenderSubmission) => Promise<void>;
    onDecline: () => Promise<boolean>;
    controls: React.ReactNode;
    isAnnotating: boolean;
}) {
    const [height, setHeight] = React.useState(initialHeight);
    const [imagePopup, setImagePopup] = React.useState<ToolPopupContent>(CLOSED_IMAGE_POPUP);
    const frameRef = React.useRef<HTMLIFrameElement>(null);
    const returnFocusRef = React.useRef<HTMLSpanElement>(null);
    const handleContentHeight = React.useCallback((contentHeight: number) => setHeight(Math.ceil(contentHeight)), []);
    const handleOpenImage = React.useCallback((images: readonly HtmlRenderImage[], index: number) => {
        if (isAnnotating) return;
        const next = renderPageImagePopup(images, index, title);
        if (!next) return;
        frameRef.current?.ownerDocument.defaultView?.focus();
        returnFocusRef.current?.focus({ preventScroll: true });
        setImagePopup(next);
    }, [isAnnotating, title]);
    const handleImagePopupChange = React.useCallback((open: boolean) => {
        setImagePopup((previous) => ({ ...previous, open }));
    }, []);
    const handleImagePopupComplete = React.useCallback((open: boolean) => {
        if (!open) {
            setImagePopup((previous) => (previous.open ? previous : CLOSED_IMAGE_POPUP));
        }
    }, []);
    return (
        <PageSelectionScope messageId={messageId} className="flex min-h-0 flex-col px-5 pb-5">
            <span ref={returnFocusRef} tabIndex={-1} className="sr-only outline-none" />
            <div className="flex min-h-0 flex-1 flex-col" inert={imagePopup.open || undefined}>
                <HtmlRenderDocument
                    partId={partId}
                    html={html}
                    title={title}
                    className="block min-h-0 w-full shrink border-0 bg-transparent"
                    style={{ height }}
                    contained
                    answerState={answerState}
                    onSubmit={onSubmit}
                    onDecline={onDecline}
                    onContentHeight={handleContentHeight}
                    onOpenImage={handleOpenImage}
                    frameRef={frameRef}
                />
                {controls ? <div className="shrink-0">{controls}</div> : null}
            </div>
            {imagePopup.image ? (
                <React.Suspense fallback={null}>
                    <ToolOutputDialog
                        popup={imagePopup}
                        onOpenChange={handleImagePopupChange}
                        onOpenChangeComplete={handleImagePopupComplete}
                        returnFocus={returnFocusRef.current ?? undefined}
                        isMobile={false}
                    />
                </React.Suspense>
            ) : null}
        </PageSelectionScope>
    );
}

function PageSelectionScope({
    messageId,
    className,
    style,
    partId,
    children,
}: {
    messageId: string;
    className?: string;
    style?: React.CSSProperties;
    partId?: string;
    children: React.ReactNode;
}) {
    const scopeRef = React.useRef<HTMLDivElement>(null);
    const chatSurfaceMode = useChatSurfaceMode();
    const showMessageTTSButtons = useConfigStore((state) => state.showMessageTTSButtons);
    return (
        <div ref={scopeRef} className={className} style={style} data-html-render={partId}>
            {children}
            <TextSelectionMenu
                containerRef={scopeRef}
                readingKey={messageId}
                canReadAloud={chatSurfaceMode !== 'mini-chat' && showMessageTTSButtons}
                frameSelections
            />
        </div>
    );
}

export function ShownPage({ part, onShowPopup }: { part: ToolPart; onShowPopup?: ShowToolPopup }) {
    const { t } = useI18n();
    const page = React.useMemo(() => renderedPage(part.tool, part.state), [part.tool, part.state]);
    const ask = usePageAsk(part, page?.ask);
    if (!page || !ask) return null;
    const plainPage = page.ui
        ? <UiPageFrame part={part} source={page.ui} ask={ask} />
        : page.html ? <HtmlRenderFrame part={part} html={page.html} title={page.title || t('chat.htmlRender.untitled')} ask={ask} onShowPopup={onShowPopup} /> : null;
    if (page.share) return <SharedPageCard part={part} page={{ ...page, share: page.share }} plainPage={plainPage} />;
    return plainPage;
}

interface HtmlRenderFrameProps {
    part: ToolPart;
    html: string;
    title: string;
    ask: RenderedPageAsk;
    onShowPopup?: ShowToolPopup;
}

function HtmlRenderFrame({ part, html, title, ask, onShowPopup }: HtmlRenderFrameProps) {
    const { t } = useI18n();
    const chatSurfaceMode = useChatSurfaceMode();
    const partId = part.id;
    const messageId = part.messageID;
    const theme = useHtmlRenderTheme();
    const loadedHtml = useRenderPageHtml(part, html);
    const pageHtml = loadedHtml ?? html;
    const [height, setHeight] = React.useState(() => pageHeights.get(partId) ?? HTML_RENDER_MIN_HEIGHT);
    // The frame's height while the page tests a taller one; the chat keeps `height`.
    const [tryHeight, setTryHeight] = React.useState<number | null>(null);
    const [fullscreen, setFullscreen] = React.useState(false);

    const frameRef = React.useRef<HTMLIFrameElement>(null);
    const blockRef = React.useRef<HTMLDivElement>(null);
    const returnFocusRef = React.useRef<HTMLSpanElement>(null);
    const directory = useEffectiveDirectory() ?? '';
    const describePage = React.useCallback((payload: BrowserAnnotationPayload): BrowserAnnotationPayload => (
        { ...payload, pageUrl: '', pageTitle: title }
    ), [title]);
    const annotation = useFrameAnnotation({
        frameRef,
        directory,
        pageKey: partId,
        intro: t('chat.htmlRender.annotate.intro'),
        describePage,
    });

    const handleContentHeight = React.useCallback((contentHeight: number) => {
        const next = clampHtmlRenderHeight(contentHeight);
        pageHeights.set(partId, next);
        setHeight(next);
        setTryHeight(null);
    }, [partId]);
    const handleTryHeight = React.useCallback((height: number) => setTryHeight(clampHtmlRenderHeight(height)), []);

    const isMobile = useUIStore((state) => state.isMobile);
    const [ownImagePopup, setOwnImagePopup] = React.useState<ToolPopupContent>(CLOSED_IMAGE_POPUP);
    const handleOpenImage = React.useCallback((images: readonly HtmlRenderImage[], index: number) => {
        if (annotation.isAnnotating) return;
        const next = renderPageImagePopup(images, index, title);
        if (!next) return;
        frameRef.current?.ownerDocument.defaultView?.focus();
        returnFocusRef.current?.focus({ preventScroll: true });
        if (onShowPopup) {
            onShowPopup(next, returnFocusRef.current ?? undefined);
        } else {
            setOwnImagePopup(next);
        }
    }, [annotation.isAnnotating, onShowPopup, title]);
    const handleOwnImagePopupChange = React.useCallback((open: boolean) => {
        setOwnImagePopup((previous) => ({ ...previous, open }));
    }, []);
    const handleOwnImagePopupComplete = React.useCallback((open: boolean) => {
        if (!open) {
            setOwnImagePopup((previous) => (previous.open ? previous : CLOSED_IMAGE_POPUP));
        }
    }, []);
    const canDownload = !isVSCodeRuntime();
    const handleDownload = React.useCallback(async () => {
        const fileName = htmlRenderFileName(title);
        const file = new File([buildHtmlRenderDocument(pageHtml, theme)], fileName, { type: 'text/html' });
        try {
            await saveFile(file);
        } catch {
            toast.error(t('chat.htmlRender.downloadFailed'));
        }
    }, [pageHtml, t, theme, title]);

    const [sent, setSent] = React.useState<HtmlRenderSubmission | null>(null);
    const [submitting, setSubmitting] = React.useState<'page' | 'note' | null>(null);
    const [note, setNote] = React.useState('');
    const [noteOpen, setNoteOpen] = React.useState(false);
    const offline = useChatActionUnavailable();
    const [scriptErrors, setScriptErrors] = React.useState<string[] | null>(null);
    const [notDrawnReport, setNotDrawnReport] = React.useState<'idle' | 'sending' | 'sent' | 'failed'>('idle');
    const notDrawnSent = notDrawnReport === 'sent';
    const answeredSummary = ask.kind === 'answered' ? ask.summary : sent?.summary;
    const pageOpen = ask.kind === 'waiting' && answeredSummary === undefined && !notDrawnSent;
    const [decline, sendDecline, declineConfirmDialog] = usePageDecline(
        part.sessionID,
        part.callID,
        pageOpen && !offline && submitting === null && notDrawnReport !== 'sending',
    );
    const handleDecline = React.useCallback(() => sendDecline(note.trim().length > 0), [note, sendDecline]);
    const answerState = React.useMemo<HtmlRenderAnswerState>(() => {
        if (ask.kind === 'answered') return { waiting: false, answer: ask.data };
        if (sent) return { waiting: false, answer: sent.data };
        return { waiting: ask.kind === 'waiting' && decline === 'idle', answer: null, declining: decline === 'sending' };
    }, [ask, sent, decline]);
    const deliverAnswer = React.useCallback(async (submission: HtmlRenderSubmission, from: 'page' | 'note') => {
        if (isChatActionUnavailable()) throw new Error(t('connection.unavailable.reconnectToSubmit'));
        setSubmitting(from);
        try {
            await answerRenderedPage({ sessionId: part.sessionID, callId: part.callID, ...submission });
            setSent(submission);
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            toast.error(t('chat.htmlRender.answerFailed'), { description: message });
            throw error;
        } finally {
            setSubmitting(null);
        }
    }, [part.callID, part.sessionID, t]);
    const handleSubmit = React.useCallback(
        (submission: HtmlRenderSubmission) => deliverAnswer(withPageNote(submission, note, t('chat.uiBlock.note.label')), 'page'),
        [deliverAnswer, note, t],
    );
    const answerWithNoteOnly = React.useCallback(() => {
        const trimmed = note.trim();
        if (!trimmed) return;
        deliverAnswer({ summary: pageAnswerSummary(`${t('chat.uiBlock.note.label')}: ${trimmed}`), data: { note: trimmed } }, 'note').catch(() => {});
    }, [deliverAnswer, note, t]);
    const waiting = pageOpen && decline !== 'declined';
    const notDrawn = scriptErrors !== null && (waiting || notDrawnSent || ask.kind === 'not-drawn');
    const handleScriptError = React.useCallback((errors: string[]) => {
        setScriptErrors(errors);
        if (isChatActionUnavailable() || !waiting || decline !== 'idle' || notDrawnReport !== 'idle') return;
        setNotDrawnReport('sending');
        answerRenderedPage({ sessionId: part.sessionID, callId: part.callID, notDrawn: errors })
            .then(() => setNotDrawnReport('sent'), () => setNotDrawnReport('failed'));
    }, [decline, notDrawnReport, part.callID, part.sessionID, waiting]);
    const canAnnotate = !isVSCodeRuntime() && loadedHtml !== null && !notDrawn;
    const blocking = waiting && pageBlocksTurn(ask);
    const [declineInPage, setDeclineInPage] = React.useState<boolean | null>(null);
    const noteOffered = waiting && !notDrawn && loadedHtml !== null;
    const [controlsShown, setControlsShown] = React.useState(false);
    if ((noteOffered || (waiting && declineInPage === false)) && !controlsShown) setControlsShown(true);
    const settled = controlsShown && !waiting && !notDrawn;
    const status = (inControls: boolean) => (
        <PageAskStatus
            ask={notDrawnSent && ask.kind !== 'not-drawn' ? { kind: 'not-drawn' } : decline === 'declined' && ask.kind === 'waiting' ? { kind: 'declined' } : ask}
            answeredSummary={answeredSummary}
            inControls={inControls}
        />
    );
    const busy = offline || submitting !== null || notDrawnReport === 'sending';
    const declineButton = waiting && declineInPage === false
        ? <DeclinePageButton onDecline={() => { void handleDecline(); }} disabled={busy} sending={decline === 'sending'} />
        : null;
    const noteShown = noteOffered || settled;
    const rowShown = declineButton !== null || (noteShown && noteOpen) || (settled && declineInPage === false);
    const answerControls = noteShown || declineButton ? (
        <>
            {noteShown ? (
                <div className="mt-2 flex min-h-6 flex-col gap-2" data-html-render-note="">
                    {noteOpen ? (
                        <ShortTextarea
                            value={note}
                            placeholder={t('chat.uiBlock.note.placeholder')}
                            aria-label={t('chat.uiBlock.note.label')}
                            disabled={submitting !== null || settled}
                            onChange={(event) => setNote(event.target.value)}
                            rows={2}
                            autoFocus={!settled}
                        />
                    ) : settled ? (rowShown ? null : status(true)) : <NoteToggle onOpen={() => setNoteOpen(true)} />}
                </div>
            ) : null}
            {rowShown ? (
                <div className="mt-2 flex min-h-8 flex-wrap items-center gap-2">
                    {settled ? status(true) : null}
                    {noteOffered && noteOpen ? (
                        <NoteOnlyButton
                            outline
                            note={note}
                            disabled={busy || decline !== 'idle'}
                            feedback={submitting === 'note' ? 'pending' : null}
                            onAnswer={answerWithNoteOnly}
                        />
                    ) : null}
                    {declineButton}
                </div>
            ) : null}
        </>
    ) : null;
    React.useEffect(() => {
        if (blocking) dispatchPageWaiting(blockRef.current);
    }, [height, blocking]);

    return (
        <div ref={blockRef} className="group/html-render my-2" data-waiting-page={blocking ? partId : undefined}>
        <span ref={returnFocusRef} tabIndex={-1} className="sr-only outline-none" />
        {waiting && offline ? <p className="typography-meta text-muted-foreground">{t('connection.unavailable.reconnectToSubmit')}</p> : null}
        {isMobile ? null : (
            <div className={cn(
                'flex h-6 items-center justify-end gap-0.5 opacity-0 transition-opacity duration-150 has-[:focus-visible]:opacity-100 group-hover/html-render:opacity-100 pointer-coarse:opacity-100',
                annotation.isAnnotating && 'opacity-100',
            )}>
                {canAnnotate ? (
                    <ToolbarTooltipButton
                        label={t('contextPanel.browser.annotate.toggle')}
                        icon="markup"
                        pressed={annotation.isAnnotating}
                        onClick={annotation.toggle}
                    />
                ) : null}
                {notDrawn || loadedHtml === null ? null : (
                    <ToolbarTooltipButton label={t('chat.htmlRender.fullscreen')} icon="fullscreen" onClick={() => setFullscreen(true)} />
                )}
                {canDownload ? (
                    <ToolbarTooltipButton label={t('chat.htmlRender.download')} icon="download" onClick={() => { void handleDownload(); }} />
                ) : null}
            </div>
        )}
        <PageSelectionScope messageId={messageId} partId={partId} className={cn('relative', tryHeight !== null && 'overflow-clip', notDrawn && 'hidden')} style={{ height }}>
            {loadedHtml === null ? (
                <div className="flex items-center gap-1 typography-meta text-muted-foreground" data-html-render-loading="">
                    <Spinner className="size-3.5" aria-hidden />
                    {t('chat.htmlRender.loadingImages')}
                </div>
            ) : (
                <HtmlRenderDocument
                    partId={partId}
                    html={loadedHtml}
                    title={title}
                    className="block size-full border-0 bg-transparent"
                    style={{
                        ...(tryHeight === null ? undefined : { height: tryHeight }),
                        ...(chatSurfaceMode === 'peek' ? { backgroundColor: opaqueSurface(theme.variables['--background']) } : undefined),
                    }}
                    answerState={answerState}
                    onSubmit={handleSubmit}
                    onDecline={handleDecline}
                    onDeclinePlaced={setDeclineInPage}
                    onScriptError={handleScriptError}
                    onContentHeight={handleContentHeight}
                    onTryHeight={handleTryHeight}
                    onOpenImage={handleOpenImage}
                    frameRef={frameRef}
                />
            )}
            {!onShowPopup && ownImagePopup.image ? (
                <React.Suspense fallback={null}>
                    <ToolOutputDialog
                        popup={ownImagePopup}
                        onOpenChange={handleOwnImagePopupChange}
                        onOpenChangeComplete={handleOwnImagePopupComplete}
                        returnFocus={returnFocusRef.current ?? undefined}
                        isMobile={isMobile}
                    />
                </React.Suspense>
            ) : null}
            {isMobile ? null : (
                <>
                    <Dialog open={fullscreen} onOpenChange={setFullscreen}>
                        <DialogContent className="max-w-[min(72rem,100%)] gap-0 overflow-hidden bg-background p-0">
                            <DialogTitle className="truncate px-5 py-4 pe-12">{title}</DialogTitle>
                            {fullscreen ? (
                                <FullscreenPage
                                    partId={partId}
                                    messageId={messageId}
                                    html={pageHtml}
                                    title={title}
                                    initialHeight={height}
                                    answerState={answerState}
                                    onSubmit={handleSubmit}
                                    onDecline={handleDecline}
                                    controls={answerControls}
                                    isAnnotating={annotation.isAnnotating}
                                />
                            ) : null}
                        </DialogContent>
                    </Dialog>
                </>
            )}
        </PageSelectionScope>
        {notDrawn ? <div className="typography-meta text-[var(--status-error-text)]" data-html-render-not-drawn="">{t('chat.htmlRender.pageNotDrawn')}</div> : null}
        {answerControls}
        {declineConfirmDialog}
        {settled ? null : status(false)}
        </div>
    );
}

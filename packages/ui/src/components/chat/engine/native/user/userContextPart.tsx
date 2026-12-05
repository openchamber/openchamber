import { opensDiff } from '@/components/comments/useOpenCommentSource';
import { isWholeFileComment } from '@/components/comments/wholeFileComment';
import type { IconName } from '@/components/icon/icons';
import { readBrowserAnnotationPrompt } from '@/lib/browser/annotationPrompt';
import { legacyChatQuoteAnchor } from '@/lib/chatQuoteAnchor';
import { fileWithDiffCommentOrigin } from '@/lib/diffCommentOrigin';
import type { ContextPartPayload } from '@/lib/messages/contextParts';
import { leadReturnLabel } from '@/lib/messages/leadReturnLabel';
import { chatQuoteExcerpt, quoteDisplayText } from '@/lib/messages/quoteDisplayText';
import { changeRequestCopy } from '@/lib/source-control/changeRequestCopy';
import { readSourceControlProvider } from '@/lib/source-control/providers/registry';
import { cn } from '@/lib/utils';
import { RECEIVED_PAGE_CARD_CLASS, ReceivedPageCard } from '../../../sharePages/received/ReceivedPageCard';
import { el, iconElement, syncClass } from '../dom';
import type { NativeContext } from '../types';
import { attachmentCitationNodes } from './userInlineText';

type ContextCardData = {
    icon: IconName;
    summary: string;
    title?: string;
    body: string;
    bodyContent?: readonly (string | HTMLElement)[];
    bodyDir?: 'ltr' | 'rtl' | 'auto';
    text: string;
    mono?: boolean;
    captionless?: boolean;
    reveal?: { label: string; activate: () => void };
    openSource?: { label: string; activate: () => void };
};

const QUOTE_BAR_CLASS = 'border-s-3 border-primary/45 ps-3';
const CARD_CLASS = 'my-3 min-w-0 max-w-full';
const basename = (path: string) => path.split('/').filter(Boolean).at(-1) ?? path;

const setActivation = (node: HTMLElement, activate: () => void) => {
    node.setAttribute('role', 'button');
    node.tabIndex = 0;
    node.onclick = activate;
    node.onkeydown = (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        activate();
    };
};

function contextCard(
    data: ContextCardData,
    filenames: readonly string[],
    context: NativeContext,
    expandPrompt: () => void,
) {
    const root = el('div', CARD_CLASS);
    const hasBody = data.body.trim().length > 0;
    const showCaption = !data.captionless || !hasBody;
    let collapsed: boolean | undefined;
    let expanded = false;
    const comment = data.text.trim()
        ? el('div', 'mt-1.5 break-words font-sans text-sm text-[var(--surface-foreground)]')
        : null;
    comment?.append(...attachmentCitationNodes(data.text.trim(), filenames, context.user?.themeVariant ?? 'dark'));
    const caption = el('div', 'flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground');
    const summary = el('span', 'truncate');
    summary.textContent = data.summary;
    caption.append(iconElement(data.icon, 'h-3.5 w-3.5 shrink-0'), summary);

    const openSource = data.openSource;
    const openButton = openSource && el('button', 'inline-flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-interactive-hover hover:text-foreground', {
        type: 'button', 'aria-label': openSource.label, title: openSource.label,
    });
    if (openButton && openSource) {
        openButton.append(iconElement('external-link', 'size-3.5'));
        openButton.onclick = (event) => {
            event.stopPropagation();
            openSource.activate();
        };
        openButton.onkeydown = (event) => event.stopPropagation();
    }

    return {
        element: root,
        dispose() {},
        setCollapsed(next: boolean) {
            if (collapsed === next) return;
            collapsed = next;
            syncClass(root, next ? `${CARD_CLASS} cursor-pointer` : CARD_CLASS);
            if (next) {
                setActivation(root, expandPrompt);
                if (data.title !== undefined) root.title = data.title;
                openButton?.remove();
            } else {
                root.removeAttribute('role');
                root.removeAttribute('tabindex');
                root.removeAttribute('title');
                root.onclick = null;
                root.onkeydown = null;
                if (openButton) caption.append(openButton);
            }
            const bar = next
                ? el('div', QUOTE_BAR_CLASS)
                : el('div', cn('min-w-0', QUOTE_BAR_CLASS, hasBody && 'cursor-pointer',
                    data.reveal && hasBody && 'text-muted-foreground transition-colors hover:text-foreground'), {
                    title: data.reveal?.label ?? data.title,
                });
            if (showCaption) {
                bar.append(caption);
            } else {
                const sr = el('span', 'sr-only');
                if (next) {
                    sr.textContent = `${data.summary}: `;
                    const preview = el('div', 'truncate text-sm text-muted-foreground');
                    preview.append(sr, data.body.trim().split('\n')[0]);
                    bar.append(preview);
                } else {
                    sr.textContent = data.summary;
                    bar.append(sr);
                }
            }
            if (!next && hasBody) {
                const quote = el('div', cn('whitespace-pre-wrap break-words', !data.reveal && 'text-muted-foreground',
                    data.mono ? 'font-mono text-xs leading-5' : 'text-sm', showCaption && 'mt-1', !expanded && 'line-clamp-4'),
                { dir: data.bodyDir });
                quote.append(...(data.bodyContent ?? [data.body]));
                bar.append(quote);
                setActivation(bar, data.reveal?.activate ?? (() => {
                    expanded = !expanded;
                    quote.classList.toggle('line-clamp-4', !expanded);
                }));
            }
            root.replaceChildren(bar);
            if (comment) {
                comment.classList.toggle('truncate', next);
                comment.classList.toggle('whitespace-pre-wrap', !next);
                root.append(comment);
            }
        },
    };
}

function describeContext(payload: ContextPartPayload, context: NativeContext): ContextCardData | null {
    const { t } = context.i18n;
    const openSource = context.user?.commentSource;
    switch (payload.kind) {
        case 'code-comment': {
            const titleFor = (file: string) => isWholeFileComment(payload)
                ? t('chat.message.context.codeCommentFile', { file })
                : payload.startLine === payload.endLine
                    ? t('chat.message.context.codeCommentLine', { file, line: payload.startLine })
                    : t('chat.message.context.codeComment', { file, start: payload.startLine, end: payload.endLine });
            return {
                icon: 'chat-1',
                summary: titleFor(fileWithDiffCommentOrigin(basename(payload.fileLabel), payload.origin)),
                title: titleFor(fileWithDiffCommentOrigin(payload.fileLabel, payload.origin)),
                body: payload.code,
                text: payload.text,
                mono: true,
                openSource: openSource?.canOpen(payload) ? {
                    label: t(opensDiff(payload.origin) ? 'chat.toolPart.openFileDiff' : 'chat.toolPart.openFile'),
                    activate: () => openSource.open(payload),
                } : undefined,
            };
        }
        case 'terminal':
            return {
                icon: 'terminal', summary: t('chat.message.terminalContext', {
                    terminal: payload.terminalLabel, start: payload.startLine, end: payload.endLine,
                }), body: payload.output, text: '', mono: true,
            };
        case 'browser-annotation': {
            const annotation = readBrowserAnnotationPrompt(payload.prompt);
            return {
                icon: 'global', summary: t('chat.message.context.browserAnnotation', { page: payload.pageUrl }), title: payload.pageUrl,
                body: annotation.texts.join('\n') || annotation.page || '', text: payload.text || annotation.comment || '',
            };
        }
        case 'pr-comment':
        case 'pr-check': {
            const term = (context.user?.descriptorOf ?? readSourceControlProvider)(payload.provider).terminology.changeRequest;
            return payload.kind === 'pr-comment'
                ? { icon: 'git-pull-request', summary: t(changeRequestCopy('chat.message.context.prComment', term), { label: payload.label }), body: payload.body, text: payload.text }
                : { icon: 'close-circle', summary: t(changeRequestCopy('chat.message.context.prCheck', term), { label: payload.label }), body: payload.output, text: payload.text, mono: true };
        }
        case 'file-quote': {
            const file = basename(payload.fileLabel);
            const summary = payload.startLine != null && payload.endLine != null
                ? payload.startLine === payload.endLine
                    ? t('chat.message.context.codeCommentLine', { file, line: payload.startLine })
                    : t('chat.message.context.codeComment', { file, start: payload.startLine, end: payload.endLine })
                : t('chat.message.context.fileQuote', { file });
            return {
                icon: 'chat-1', summary, title: payload.fileLabel, body: payload.quote, text: payload.text,
                openSource: openSource?.canOpen({ source: 'file-quote' }) ? {
                    label: t('chat.toolPart.openFile'),
                    activate: () => openSource.open({ fileLabel: payload.fileLabel, startLine: payload.startLine ?? 0 }),
                } : undefined,
            };
        }
        case 'chat-quote': {
            const sourceMessageId = payload.messageId;
            const highlights = context.user?.quoteHighlights;
            const excerpt = chatQuoteExcerpt(payload.quote, payload.anchor);
            const mark = excerpt.hasContext
                ? el('mark', 'rounded-sm bg-foreground/12 px-0.5 text-foreground box-decoration-clone')
                : null;
            if (mark) mark.textContent = excerpt.quote;
            return {
                icon: 'chat-1', summary: t('chat.message.context.chatQuote'), body: quoteDisplayText(payload.quote),
                bodyContent: mark ? [excerpt.prefix, mark, excerpt.suffix] : [excerpt.quote], bodyDir: excerpt.dir ?? 'auto',
                text: payload.text, captionless: true,
                reveal: highlights && sourceMessageId ? {
                    label: t('chat.message.context.showQuoteSource'),
                    activate: () => highlights.reveal(sourceMessageId, payload.anchor ?? legacyChatQuoteAnchor(payload.quote)),
                } : undefined,
            };
        }
        case 'lead-return':
            return { icon: 'history', summary: leadReturnLabel(payload, t), body: '', text: '' };
        default:
            return null;
    }
}

export function buildUserContextPart(
    payload: ContextPartPayload, filenames: readonly string[], context: NativeContext, expand: () => void,
) {
    if (payload.kind === 'shared-page') {
        const element = el('div', RECEIVED_PAGE_CARD_CLASS, { 'data-component': 'received-page-card' });
        const island = context.islands.mount(element, <ReceivedPageCard payload={payload} contentsOnly />);
        return { element, setCollapsed() {}, dispose: () => island.dispose() };
    }
    const data = describeContext(payload, context);
    return data && contextCard(data, filenames, context, expand);
}

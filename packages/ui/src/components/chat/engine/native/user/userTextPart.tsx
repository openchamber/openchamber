import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import { getFileTypeIconHref } from '@/lib/fileTypeIcons';
import { isInvisibleText } from '@/lib/invisibleText';
import {
    findAttachmentPart, resolveAttachmentOpenTarget, type AttachmentOpenTarget,
} from '@/lib/messages/attachmentPreview';
import { parseSkillHref } from '@/lib/messages/inlineMessageLinks';
import { extractTerminalContexts } from '@/lib/messages/terminalContext';
import type { FilePart, TextPart } from '@/lib/opencode/model';
import { appOwnOrigins } from '@/lib/router/appOrigins';
import { hasTextSelectionInside } from '@/lib/textSelection';
import { onNextFrame } from '@/lib/timing/onNextFrame';
import type { ReferenceLinkChips } from '../../../message/parts/referenceLinkChips';
import type { SessionMentionChips } from '../../../message/parts/sessionMentionChips';
import { prepareUserMarkdownContent } from '../../../message/parts/userTextPartContent';
import type { AgentMentionInfo } from '../../../message/types';
import { el, syncAttribute, syncClass } from '../dom';
import { NativeMarkdownView } from '../markdown';
import { subscribeAppearance, syncHyphenation } from '../markdown/markdownAppearance';
import type { NativeContext } from '../types';
import { openSkill, plainUserText, userMarkdownLink } from './userInlineText';

export type TextPartDependencies = {
    filenames: readonly string[];
    files: readonly FilePart[];
    isOpenable: (name: string) => boolean;
    sessions: SessionMentionChips;
    references: ReferenceLinkChips;
    expand(): void;
    onMeasure(): void;
    openAttachment(target: AttachmentOpenTarget, event: MouseEvent | KeyboardEvent): void;
};

function mountMarkdown(text: HTMLElement, part: TextPart, content: string, mention: AgentMentionInfo | undefined,
    { filenames, isOpenable, sessions, references }: TextPartDependencies, context: NativeContext) {
    const prepared = prepareUserMarkdownContent({
        textContent: content,
        agentMention: mention,
        skillNames: new Set(context.user?.skillPaths.keys()),
        attachments: filenames.map((filename) => ({
            filename,
            iconId: getFileTypeIconHref(filename, { themeVariant: context.user?.themeVariant ?? 'dark' }).slice(1),
            openable: isOpenable(filename),
        })),
        sessionMentions: { chips: sessions, origins: appOwnOrigins() },
    });
    const view = new NativeMarkdownView({
        user: true,
        messageId: part.messageID,
        directory: context.directory,
        theme: context.user?.theme,
        className: '[&_.markdown-content>*:first-child]:mt-0 [&_.markdown-content>*:last-child]:mb-0',
        guestLinks: context.user?.guestLinks,
        renderUserLink: sessions.size || references.size ? (href) => userMarkdownLink(href, sessions, references, context) : undefined,
    }, context.islands);
    view.update(prepared, false);
    text.append(view.element);
    return view;
}

export type TextPartMeasure = { readonly truncated: boolean; readonly lines: number };

export function buildUserTextPart(
    part: TextPart, mention: AgentMentionInfo | undefined, deps: TextPartDependencies, context: NativeContext,
    measured?: TextPartMeasure,
) {
    const { visibleText, contexts } = extractTerminalContexts(part.text);
    if (isInvisibleText(visibleText) && contexts.length === 0) return null;
    const root = el('div', 'relative');
    const text = el('div', undefined, { 'data-user-text-part': part.id });
    root.append(text);
    const markdown = context.settings?.userMessageRenderingMode !== 'plain';
    const markdownView = markdown
        ? mountMarkdown(text, part, visibleText, mention, deps, context)
        : null;
    const hyphenation = () => syncHyphenation(text, visibleText);
    const stopAppearance = markdown ? undefined : subscribeAppearance({ hyphenation });
    if (!markdown) hyphenation();
    if (!markdown) text.append(...plainUserText(visibleText, mention, deps.filenames, deps.isOpenable, deps.sessions, deps.references, context));

    const terminalIslands = contexts.map((terminal, index) => {
        if (index === 0) root.append(el('div', 'mt-2 space-y-1.5'));
        const details = el('details', 'oc-tile rounded-md px-2 py-1.5 text-xs');
        const summary = el('summary', 'cursor-pointer text-muted-foreground');
        summary.textContent = context.i18n.t('chat.message.terminalContext', {
            terminal: terminal.terminalLabel, start: terminal.startLine, end: terminal.endLine,
        });
        details.append(summary);
        root.lastElementChild?.append(details);
        return context.islands.mount(details, <ScrollableOverlay
            as="pre"
            outerClassName="mt-2 max-h-48"
            className="whitespace-pre-wrap font-mono text-[var(--surface-foreground)]"
            disableHorizontal
        >{terminal.text}</ScrollableOverlay>);
    });

    let collapsed = false;
    let truncated = measured?.truncated ?? false;
    let lines = measured?.lines ?? 1;
    let stopMeasuring: (() => void) | undefined;
    const updateClass = () => {
        const base = 'break-words font-sans typography-markdown-body';
        const plain = markdown ? '' : ' whitespace-pre-wrap [unicode-bidi:plaintext] text-start';
        const clamp = collapsed ? ' line-clamp-2' : '';
        const cursor = collapsed && truncated ? ' cursor-pointer' : '';
        syncClass(text, `${base}${plain}${clamp}${cursor}`);
        syncAttribute(text, 'data-user-message-collapsed', collapsed && markdown ? '' : undefined);
    };
    updateClass();
    const measure = () => {
        if (!collapsed || !text.isConnected) return;
        const nextTruncated = text.scrollHeight > text.clientHeight;
        const nextLines = text.clientHeight > Number.parseFloat(getComputedStyle(text).lineHeight) * 1.5 ? 2 : 1;
        if (truncated === nextTruncated && lines === nextLines) return;
        truncated = nextTruncated;
        lines = nextLines;
        updateClass();
        deps.onMeasure();
    };
    const startMeasuring = () => {
        queueMicrotask(measure);
        const cancelFrame = onNextFrame(measure);
        const resize = new ResizeObserver(measure);
        resize.observe(text);
        const observeChildren = () => {
            for (const child of text.children) resize.observe(child);
        };
        observeChildren();
        const mutation = markdown ? new MutationObserver(() => {
            observeChildren();
            measure();
        }) : null;
        mutation?.observe(text, { childList: true, subtree: true });
        return () => {
            cancelFrame();
            mutation?.disconnect();
            resize.disconnect();
        };
    };

    const openCitation = (chip: HTMLElement, event: MouseEvent | KeyboardEvent) => {
        const target = resolveAttachmentOpenTarget(findAttachmentPart(chip.getAttribute('data-attachment-open'), deps.files), deps.files);
        if (target) deps.openAttachment(target, event);
    };
    text.onclick = (event) => {
        const target = event.target instanceof Element ? event.target : null;
        const citation = target?.closest<HTMLElement>('[data-attachment-open]');
        if (citation) {
            event.preventDefault();
            event.stopPropagation();
            if (!hasTextSelectionInside(text)) openCitation(citation, event);
            return;
        }
        const skill = target?.closest<HTMLElement>('[data-skill-name]')?.dataset.skillName
            ?? parseSkillHref(target?.closest('a[href]')?.getAttribute('href'));
        if (skill) {
            event.preventDefault();
            event.stopPropagation();
            openSkill(context, skill);
            return;
        }
        if (!collapsed || target?.closest('a,button,summary,[role="button"]') || hasTextSelectionInside(text)) return;
        if (text.scrollHeight > text.clientHeight) {
            truncated = true;
            deps.expand();
        }
    };
    text.onkeydown = (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        const chip = event.target;
        if (!(chip instanceof HTMLElement) || chip.tagName === 'BUTTON' || !chip.hasAttribute('data-attachment-open')) return;
        event.preventDefault();
        event.stopPropagation();
        openCitation(chip, event);
    };

    return {
        element: root,
        get lines() { return lines; },
        get truncated() { return truncated; },
        setCollapsed(next: boolean, enabled: boolean) {
            if (!enabled) truncated = false;
            if (collapsed === next) return;
            collapsed = next;
            updateClass();
            stopMeasuring?.();
            stopMeasuring = next ? startMeasuring() : undefined;
        },
        dispose() {
            stopMeasuring?.();
            stopAppearance?.();
            markdownView?.dispose();
            for (const island of terminalIslands) island.dispose();
        },
    };
}

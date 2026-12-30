import { attachmentBasename } from '@/lib/attachmentIdentity';
import { attachmentVideoSource, collectOpenableAttachmentNames, isOpenableAttachmentName, onlyAttachmentCitations, type AttachmentOpenTarget } from '@/lib/messages/attachmentPreview';
import { readContextPart } from '@/lib/messages/contextParts';
import type { FilePart, Part, TextPart } from '@/lib/opencode/model';
import type { PromptOrigin } from '@/lib/opencode/prompt-origin';
import { openSessionLink } from '@/lib/router/openSessionFromRoute';
import { isDesktopShell } from '@/lib/desktop';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { cn } from '@/lib/utils';
import { MessageFilesDisplay } from '../../../FileAttachment';
import { dispatchRowExpand } from '../../../lib/scroll/timelineScrollIntent';
import { USER_BUBBLE_TEXT_LINK_CLASS } from '../../../message/body/userBubbleLinkStyle';
import { contextPartClipsWhenCollapsed, contextPartsPastCollapse, extractTextContent, isEmptyTextPart } from '../../../message/partUtils';
import { observeAttachmentTileVisibility } from '../../../message/parts/attachmentTileVisibility';
import { referenceLinkChipsOf, type ReferenceLinkChips } from '../../../message/parts/referenceLinkChips';
import { sessionMentionChipsOf } from '../../../message/parts/sessionMentionChips';
import type { AgentMentionInfo, ToolPopupContent } from '../../../message/types';
import { el, islandHost, syncAttribute, syncChildren, syncClass, syncText } from '../dom';
import type { IslandHandle } from '../islandHub';
import type { NativeContext } from '../types';
import { buildUserContextPart } from './userContextPart';
import { inlineButtonStyle } from './userInlineText';
import { buildUserTextPart, type TextPartDependencies, type TextPartMeasure } from './userTextPart';

const NO_REFERENCES: ReferenceLinkChips = new Map();
const TITLE_SLOT = '\u0000';
const MAX_EXPANDED_PROMPTS = 1_000;
const expandedPrompts = new Set<string>();

function promptOriginLabel(text: string): HTMLElement {
    const label = el('span', 'shrink-0');
    label.textContent = text;
    return label;
}

type BodyInput = {
    messageId: string;
    sliceName?: string;
    parts: Part[];
    agentMention?: AgentMentionInfo;
    origin?: PromptOrigin;
};

type TextView = NonNullable<ReturnType<typeof buildUserTextPart>>;
type ContextView = NonNullable<ReturnType<typeof buildUserContextPart>>;
type RenderedPart = {
    part: Part;
    text?: TextView;
    createCard?: () => ContextView | null;
    card?: ContextView | null;
};

const isInStuckTurnHeader = (element: HTMLElement): boolean => {
    const header = element.closest<HTMLElement>('[data-turn-sticky-header]');
    const chat = header?.closest<HTMLElement>('[data-scrollbar="chat"]');
    return Boolean(header && chat && Math.abs(header.getBoundingClientRect().top - chat.getBoundingClientRect().top) < 1);
};

export function createUserMessageBody(showPopup: (content: ToolPopupContent, trigger?: HTMLElement) => void) {
    const element = el('div', 'relative w-full group/message');
    element.style.contain = 'layout';
    const texts = el('div', 'leading-relaxed text-foreground/90 text-base overflow-hidden scrollbar-none in-data-[turn-sticky-header]:max-h-[40dvh] in-data-[turn-sticky-header]:overflow-y-auto in-data-[turn-sticky-header]:overscroll-contain');
    const footer = el('div', 'mt-1 flex min-w-0 items-center justify-end gap-1.5 typography-micro text-muted-foreground');
    const separator = el('span', undefined, { 'aria-hidden': 'true' });
    separator.textContent = '·';
    const toggle = el('button', cn('shrink-0', USER_BUBBLE_TEXT_LINK_CLASS), { type: 'button' });
    inlineButtonStyle(toggle);
    element.append(texts);

    let context: NativeContext;
    let parts: Part[] = [];
    let rendered: RenderedPart[] = [];
    let expanded = false;
    let disclosureKey: string | null = null;
    let filesHost: HTMLElement | undefined;
    let filesIsland: IslandHandle | undefined;
    let filesScrollbar: IslandHandle | undefined;
    let stopWatchingFiles: (() => void) | undefined;
    let shownFiles: readonly FilePart[] = [];
    let origin: PromptOrigin | undefined;
    let stopTitle: (() => void) | undefined;
    let liveTitle: string | undefined;
    let originLink: HTMLElement | undefined;
    let previousInput: BodyInput | undefined;
    let previousContext: NativeContext | undefined;

    const syncFooter = (show: boolean, hiddenCount: number) => {
        if (show) {
            const { t } = context.i18n;
            syncText(toggle, hiddenCount > 0
                ? t('chat.message.userText.showMoreHidden', { count: hiddenCount })
                : t(expanded ? 'chat.message.userText.showLess' : 'chat.message.userText.showMore'));
            syncAttribute(toggle, 'aria-expanded', String(expanded));
        }
        if (!originLink && !show) {
            footer.remove();
            return;
        }
        syncChildren(footer, [
            ...(originLink ? [originLink] : []),
            ...(originLink && show ? [separator] : []),
            ...(show ? [toggle] : []),
        ]);
        if (footer.parentElement !== element) element.append(footer);
    };

    const syncCollapse = () => {
        const enabled = context.settings?.collapsibleUserMessages !== false;
        const collapsed = enabled && !expanded;
        let lines = 0;
        let truncated = false;
        for (const entry of rendered) {
            entry.text?.setCollapsed(collapsed, enabled);
            lines += entry.text?.lines ?? 0;
            truncated ||= entry.text?.truncated ?? false;
        }
        const hidden = collapsed ? contextPartsPastCollapse(parts, lines) : null;
        const children: HTMLElement[] = [];
        let islandsChanged = false;
        for (const entry of rendered) {
            if (hidden?.has(entry.part)) {
                if (entry.card) islandsChanged = true;
                entry.card?.dispose();
                entry.card = undefined;
                continue;
            }
            if (entry.createCard && entry.card === undefined) {
                entry.card = entry.createCard();
                islandsChanged = true;
            }
            entry.card?.setCollapsed(collapsed);
            truncated ||= collapsed && Boolean(entry.card) && contextPartClipsWhenCollapsed(entry.part);
            const child = entry.card?.element ?? entry.text?.element;
            if (child) children.push(child);
        }
        syncChildren(texts, children);
        syncFooter(enabled && (expanded || truncated || Boolean(hidden?.size)), hidden?.size ?? 0);
        if (islandsChanged) context.islands.requestCommit?.();
    };

    const setExpanded = (next: boolean) => {
        expanded = next;
        if (!disclosureKey) return;
        expandedPrompts.delete(disclosureKey);
        if (!next) return;
        expandedPrompts.add(disclosureKey);
        if (expandedPrompts.size > MAX_EXPANDED_PROMPTS) {
            const oldest = expandedPrompts.values().next().value;
            if (oldest !== undefined) expandedPrompts.delete(oldest);
        }
    };

    const expand = () => {
        if (expanded) return;
        if (!isInStuckTurnHeader(element)) dispatchRowExpand(element);
        setExpanded(true);
        syncCollapse();
    };
    toggle.onclick = (event) => {
        event.stopPropagation();
        if (!expanded) expand();
        else {
            setExpanded(false);
            syncCollapse();
        }
    };

    const openAttachment: TextPartDependencies['openAttachment'] = (target: AttachmentOpenTarget, event) => {
        if (target.kind === 'popup') {
            const chip = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-attachment-open]') : null;
            showPopup(target.popup, chip ?? undefined);
        }
        else context.user?.openAttachment(target, event);
    };

    const disposeParts = () => {
        for (const part of rendered) {
            part.text?.dispose();
            part.card?.dispose();
        }
        rendered = [];
    };
    const removeFiles = () => {
        filesIsland?.dispose();
        filesScrollbar?.dispose();
        filesHost?.remove();
        filesIsland = undefined;
        filesScrollbar = undefined;
        filesHost = undefined;
        shownFiles = [];
    };
    const syncFiles = (next: FilePart[]) => {
        const changed = next.length !== shownFiles.length || next.some((part, index) => part !== shownFiles[index]);
        if (changed && next.length) {
            shownFiles = next;
            const strip = <MessageFilesDisplay files={next} onShowPopup={showPopup} compact compactTilesOnly />;
            if (filesIsland) filesIsland.update(strip);
            else {
                filesHost = el('div');
                const target = el('div', 'overlay-scrollbar-target overlay-scrollbar-container flex-none w-full h-auto overflow-auto px-1 py-0.5');
                const tiles = el('div', 'flex snap-x snap-mandatory gap-1.5');
                const tilesHost = islandHost();
                const scrollbarHost = islandHost();
                tiles.append(tilesHost);
                target.append(tiles);
                filesHost.append(target, scrollbarHost);
                element.prepend(filesHost);
                filesIsland = context.islands.mount(tilesHost, strip);
                filesScrollbar = context.islands.mount(scrollbarHost, <OverlayScrollbar containerRef={{ current: target }} />);
            }
        } else if (changed) {
            removeFiles();
        }
        if (filesHost) syncClass(filesHost, `overlay-scrollbar-wrapper relative flex flex-col min-h-0 overflow-hidden overlay-scrollbar-wrapper--no-gutter -mx-1 w-auto ${parts.length ? 'mb-2' : 'mt-0'}`);
        if (changed) context.islands.requestCommit?.();
    };
    const renderParts = (input: BodyInput) => {
        const measuredByText = new Map<string, TextPartMeasure>();
        const sameLayout = previousContext?.settings?.userMessageRenderingMode === context.settings?.userMessageRenderingMode;
        if (sameLayout) for (const entry of rendered) {
            if (entry.text && entry.part.type === 'text') measuredByText.set(entry.part.text, { truncated: entry.text.truncated, lines: entry.text.lines });
        }
        disposeParts();
        const textParts = input.parts.filter((part): part is TextPart => part.type === 'text' && !isEmptyTextPart(part)
            && readContextPart(part)?.kind !== 'lead-return');
        const filenames = input.parts.flatMap((part) => part.type === 'file' && part.filename ? [attachmentBasename(part.filename)] : []);
        const files = input.parts.filter((part): part is FilePart => part.type === 'file' && Boolean(part.url));
        const openable = collectOpenableAttachmentNames(files);
        const sessions = sessionMentionChipsOf(input.parts);
        const user = context.user;
        const userTexts = textParts.flatMap((part) => readContextPart(part) ? [] : [extractTextContent(part)]);
        const references = user ? referenceLinkChipsOf(userTexts, input.parts, user.urls, user.trackerUrls) : NO_REFERENCES;
        const inlineReferenceParts = new Set([...references.values()].map(({ part }) => part));
        const fileStripParts = input.parts.filter((part): part is FilePart => part.type === 'file' && Boolean(part.mime || part.url) && !inlineReferenceParts.has(part));
        const citationsOnly = onlyAttachmentCitations(userTexts, fileStripParts);
        const visible = textParts.filter(part => !inlineReferenceParts.has(part) && (!citationsOnly || readContextPart(part)));
        parts = visible;
        const deps: TextPartDependencies = {
            filenames, files, isOpenable: (name) => isOpenableAttachmentName(openable, name),
            sessions, references, expand, onMeasure: syncCollapse, openAttachment,
        };
        let unusedMention = input.agentMention;
        rendered = visible.map((part) => {
            const mention = unusedMention?.token && extractTextContent(part).includes(unusedMention.token) ? unusedMention : undefined;
            if (mention) unusedMention = undefined;
            const payload = readContextPart(part);
            return payload
                ? { part, createCard: () => buildUserContextPart(payload, filenames, context, expand) }
                : { part, text: buildUserTextPart(part, mention, deps, context, measuredByText.get(part.text)) ?? undefined };
        });
        return fileStripParts;
    };

    const drawOrigin = () => {
        originLink = undefined;
        if (!origin) return;
        const sourceId = origin.sessionID;
        const title = liveTitle ?? origin.title;
        const button = el('button', cn('min-w-0 truncate', USER_BUBBLE_TEXT_LINK_CLASS), {
            type: 'button', title: title || undefined, dir: title ? 'auto' : undefined,
        });
        inlineButtonStyle(button);
        button.onclick = (event) => {
            event.stopPropagation();
            void openSessionLink(sourceId, null);
        };
        const { t } = context.i18n;
        button.textContent = title || t('chat.message.userText.promptedByUnknown');
        if (!title) {
            originLink = button;
            return;
        }
        const [before, after = ''] = t('chat.message.userText.promptedBy', { title: TITLE_SLOT }).split(TITLE_SLOT);
        const wrapper = el('span', 'flex min-w-0 items-center whitespace-pre');
        if (before) wrapper.append(promptOriginLabel(before));
        wrapper.append(button);
        if (after) wrapper.append(promptOriginLabel(after));
        originLink = wrapper;
    };

    const watchOrigin = () => {
        stopTitle?.();
        liveTitle = undefined;
        let subscribing = true;
        stopTitle = origin && context.user?.watchOriginTitle(origin.sessionID, (title) => {
            if (liveTitle === title) return;
            liveTitle = title;
            if (subscribing) return;
            drawOrigin();
            syncCollapse();
        });
        subscribing = false;
    };

    return {
        element,
        update(input: BodyInput, next: NativeContext) {
            context = next;
            const old = previousContext;
            const oldUser = old?.user;
            const user = next.user;
            const disclosureChanged = input.messageId !== previousInput?.messageId || input.sliceName !== previousInput?.sliceName
                || next.sessionId !== old?.sessionId || next.directory !== old?.directory;
            if (disclosureChanged) {
                disclosureKey = isDesktopShell()
                    ? JSON.stringify([getRuntimeKey(), next.directory, next.sessionId, input.messageId, input.sliceName])
                    : null;
                expanded = disclosureKey !== null && expandedPrompts.has(disclosureKey);
            }
            const contentChanged = input.parts !== previousInput?.parts || input.agentMention !== previousInput?.agentMention
                || next.i18n.t !== old?.i18n.t || next.settings?.userMessageRenderingMode !== old?.settings?.userMessageRenderingMode
                || next.directory !== old?.directory || user?.urls !== oldUser?.urls || user?.trackerUrls !== oldUser?.trackerUrls
                || user?.descriptorOf !== oldUser?.descriptorOf
                || user?.skillPaths !== oldUser?.skillPaths || user?.themeVariant !== oldUser?.themeVariant
                || user?.theme !== oldUser?.theme || user?.guestLinks !== oldUser?.guestLinks
                || user?.commentSource !== oldUser?.commentSource || user?.quoteHighlights !== oldUser?.quoteHighlights
                || user?.openAttachment !== oldUser?.openAttachment || user?.openReceivedPage !== oldUser?.openReceivedPage;
            if (contentChanged) stopWatchingFiles?.();
            const fileStripParts = contentChanged ? renderParts(input) : undefined;

            let originChanged = false;
            if (origin?.sessionID !== input.origin?.sessionID || user?.watchOriginTitle !== oldUser?.watchOriginTitle) {
                origin = input.origin;
                watchOrigin();
                drawOrigin();
                originChanged = true;
            } else if (origin?.title !== input.origin?.title || next.i18n.t !== old?.i18n.t) {
                origin = input.origin;
                drawOrigin();
                originChanged = true;
            }
            const collapseChanged = next.settings?.collapsibleUserMessages !== old?.settings?.collapsibleUserMessages;
            if ((collapseChanged || disclosureChanged) && next.settings?.collapsibleUserMessages === false) setExpanded(false);
            previousInput = input;
            previousContext = next;
            if (contentChanged || collapseChanged || originChanged || disclosureChanged) syncCollapse();
            if (fileStripParts) {
                stopWatchingFiles = fileStripParts.length
                    ? observeAttachmentTileVisibility(texts, input.parts, next.settings?.userMessageRenderingMode === 'plain',
                        (covered) => syncFiles(fileStripParts.filter((part) => !covered.has(part) || attachmentVideoSource(part))))
                    : undefined;
                if (!fileStripParts.length) syncFiles([]);
            }
        },
        dispose() {
            stopWatchingFiles?.();
            stopWatchingFiles = undefined;
            disposeParts();
            removeFiles();
            stopTitle?.();
            stopTitle = undefined;
            origin = undefined;
            originLink = undefined;
            expanded = false;
            disclosureKey = null;
            previousInput = undefined;
            previousContext = undefined;
            footer.remove();
            texts.replaceChildren();
        },
    };
}
import { OverlayScrollbar } from '@/components/ui/OverlayScrollbar';

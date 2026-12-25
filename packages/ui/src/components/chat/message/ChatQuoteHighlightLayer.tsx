
import React from 'react';
import { createPortal } from 'react-dom';

import {
    findChatQuoteRoots,
    findUiRenderQuoteRoot,
    resolveChatQuoteRanges,
    type ChatQuoteAnchor,
} from '@/lib/chatQuoteAnchor';
import { cn } from '@/lib/utils';
import { useCommentEditorSave } from '@/hooks/useCommentEditorSave';

import type { ChatQuoteHighlightStore } from '../hooks/chatQuoteHighlightStore';
import { ChatColumnSessionContext } from '../chatColumnSession';
import { ChatQuoteMarkPopover } from './ChatQuoteMarkPopover';
import { quoteCapsulePlacer, type QuoteCapsuleAnchor, type QuoteCapsulePlacement } from './quoteCapsulePlacer';
import type { HtmlRenderMark } from './parts/htmlRender';
import { CHAT_QUOTE_CAPSULE_CLASS } from './parts/chatQuoteCapsule';
import { onPageMarkClick, revealPageMark, setPageMarks } from './pageQuoteBridge';
import { dispatchNavigationRelease } from '../lib/scroll/timelineScrollIntent';

const MARK_HIGHLIGHT = 'oc-chat-quote';
const FOCUS_HIGHLIGHT = 'oc-chat-quote-focus';
const QUESTION_HIGHLIGHT = 'oc-chat-question';
const FLASH_DURATION_MS = 1600;
const POPOVER_OPEN_DELAY_MS = 400;
const POPOVER_CLOSE_DELAY_MS = 250;
const CORRIDOR_PADDING_PX = 6;
const REVEAL_ATTEMPTS = 10;

const supportsHighlights = (): boolean => 'Highlight' in window && 'highlights' in CSS;

type PaintOwner = { readonly layer: 'marks' | 'focus' | 'flash' };

const paintedRanges = new Map<string, Map<PaintOwner, Range[]>>();

function paint(name: string, owner: PaintOwner, ranges: Range[]): void {
    if (!supportsHighlights()) return;
    const owners = paintedRanges.get(name) ?? new Map<PaintOwner, Range[]>();
    if (ranges.length > 0) {
        owners.set(owner, ranges);
    } else {
        owners.delete(owner);
    }
    paintedRanges.set(name, owners);

    const all = [...owners.values()].flat();
    if (all.length === 0) {
        CSS.highlights.delete(name);
        return;
    }
    const highlight = new Highlight(...all);
    highlight.priority = name === FOCUS_HIGHLIGHT ? 1 : 0;
    CSS.highlights.set(name, highlight);
}

const nextFrame = (): Promise<void> => new Promise((resolve) => {
    window.requestAnimationFrame(() => resolve());
});

interface ChatQuoteHighlightLayerProps {
    store: ChatQuoteHighlightStore;
    scrollNode: HTMLElement | null;
    loadHistoryUntilMessage: (messageId: string) => Promise<boolean>;
    scrollToMessage: (messageId: string, options?: { behavior?: ScrollBehavior }) => Promise<boolean>;
}

function markAtPoint(ranges: Map<string, Range[]>, x: number, y: number): string | null {
    for (const [id, parts] of ranges) {
        for (const range of parts) {
            for (const rect of range.getClientRects()) {
                if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) return id;
            }
        }
    }
    return null;
}

const boundsOf = (parts: Range[]): DOMRect => {
    const [first, ...rest] = parts.map((range) => range.getBoundingClientRect());
    let { left, top, right, bottom } = first;
    for (const rect of rest) {
        left = Math.min(left, rect.left);
        top = Math.min(top, rect.top);
        right = Math.max(right, rect.right);
        bottom = Math.max(bottom, rect.bottom);
    }
    return new DOMRect(left, top, right - left, bottom - top);
};

type PopoverState = {
    markId: string;
    rect: DOMRect;
    measure?: () => DOMRect;
    portal?: HTMLElement | null;
};

type CapsuleOverlayState = {
    scrollNode: HTMLElement;
    items: QuoteCapsulePlacement[];
};

const samePlacements = (left: readonly QuoteCapsulePlacement[], right: readonly QuoteCapsulePlacement[]): boolean => (
    left.length === right.length && left.every((item, index) => {
        const other = right[index];
        return item.id === other.id && item.number === other.number && item.left === other.left && item.top === other.top;
    })
);

const capsuleMarkIdAt = (target: EventTarget | null): string | null => {
    if (!(target instanceof Element)) return null;
    return target.closest('[data-chat-quote-capsule]')?.getAttribute('data-mark-id') ?? null;
};

const OVERLAY_SELECTOR = '[data-chat-quote-overlay]';
const MARKED_SELECTOR = '[data-message-id], [data-ui-render-message]';

const isOverlayNode = (node: Node): boolean => node instanceof Element && node.matches(OVERLAY_SELECTOR);

const isOverlayMutation = ({ target, addedNodes, removedNodes }: MutationRecord): boolean => {
    const element = target instanceof Element ? target : target.parentElement;
    if (element?.closest(OVERLAY_SELECTOR)) return true;
    const changed = [...addedNodes, ...removedNodes];
    return changed.length > 0 && changed.every(isOverlayNode);
};

const isOfMessage = (element: Element, messageIds: ReadonlySet<string>): boolean => (
    messageIds.has(element.getAttribute('data-message-id') ?? '')
    || messageIds.has(element.getAttribute('data-ui-render-message') ?? '')
);

const carriesMessage = (node: Node, messageIds: ReadonlySet<string>): boolean => (
    node instanceof Element
    && (isOfMessage(node, messageIds) || [...node.querySelectorAll(MARKED_SELECTOR)].some((element) => isOfMessage(element, messageIds)))
);

const isInsideMessage = (node: Node, messageIds: ReadonlySet<string>): boolean => {
    const element = node instanceof Element ? node : node.parentElement;
    for (let owner = element?.closest(MARKED_SELECTOR); owner; owner = owner.parentElement?.closest(MARKED_SELECTOR)) {
        if (isOfMessage(owner, messageIds)) return true;
    }
    return false;
};

const capsuleAnchorOf = (id: string, number: number, range: Range, root: Element, contentTop: number): QuoteCapsuleAnchor | null => {
    const found = quoteCapsulePlacer.lineOf(range);
    if (!found) return null;
    const message = root.closest('[data-message-id]') ?? root;
    const text = root.getBoundingClientRect();
    const column = (root.closest('.chat-message-column') ?? message).getBoundingClientRect();
    const { top, bottom } = message.getBoundingClientRect();
    const above = quoteCapsulePlacer.HEIGHT + quoteCapsulePlacer.GAP;
    return { id, number, ...found, text, column, limits: { top: Math.max(contentTop, top - above), bottom } };
};

const CHECK_LINES = 1;
const PLACE_NUMBERS = 2;
const RESOLVE_QUOTES = 3;

const lowestRowOf = (scrollNode: HTMLElement, messageId: string): Element | null => {
    let lowest: Element | null = null;
    for (const message of scrollNode.querySelectorAll(`[data-message-id="${CSS.escape(messageId)}"]`)) {
        if (!lowest || message.getBoundingClientRect().bottom > lowest.getBoundingClientRect().bottom) lowest = message;
    }
    return lowest;
};

const messageContinuesBelow = (scrollNode: HTMLElement, messageId: string): boolean => (
    lowestRowOf(scrollNode, messageId)?.hasAttribute('data-message-continues') === true
);

const scrollToNextSlice = (scrollNode: HTMLElement, messageId: string): void => {
    const lowest = lowestRowOf(scrollNode, messageId);
    if (lowest) scrollNode.scrollTop += lowest.getBoundingClientRect().bottom - scrollNode.getBoundingClientRect().top;
};

export const ChatQuoteHighlightLayer = React.memo(function ChatQuoteHighlightLayer({
    store,
    scrollNode,
    loadHistoryUntilMessage,
    scrollToMessage,
}: ChatQuoteHighlightLayerProps) {
    const session = React.useContext(ChatColumnSessionContext);
    const marks = React.useSyncExternalStore(store.subscribe, store.getMarks);
    const chipFocusedMarkId = React.useSyncExternalStore(store.subscribe, store.getChipFocus);
    const [popover, setPopover] = React.useState<PopoverState | null>(null);
    const [capsuleOverlay, setCapsuleOverlay] = React.useState<CapsuleOverlayState | null>(null);
    const [editing, setEditing] = React.useState(false);
    const focusedMarkId = chipFocusedMarkId ?? popover?.markId ?? null;
    const rangesRef = React.useRef(new Map<string, Range[]>());
    const [owners] = React.useState(() => ({
        marks: { layer: 'marks' } satisfies PaintOwner,
        focus: { layer: 'focus' } satisfies PaintOwner,
        flash: { layer: 'flash' } satisfies PaintOwner,
    }));
    const [pageOwner] = React.useState(() => Symbol('page marks owner'));
    const marksRef = React.useRef(marks);
    marksRef.current = marks;
    const scrollNodeRef = React.useRef(scrollNode);
    scrollNodeRef.current = scrollNode;
    const scrollToMessageRef = React.useRef(scrollToMessage);
    scrollToMessageRef.current = scrollToMessage;
    const loadHistoryUntilMessageRef = React.useRef(loadHistoryUntilMessage);
    loadHistoryUntilMessageRef.current = loadHistoryUntilMessage;
    const revealGenerationRef = React.useRef(0);
    const flashTimerRef = React.useRef<number | null>(null);
    const cancelRevealRef = React.useRef<(() => void) | null>(null);

    React.useEffect(() => () => {
        revealGenerationRef.current += 1;
        cancelRevealRef.current?.();
    }, [scrollNode, store, session?.sessionId, session?.directory]);

    React.useEffect(() => {
        if (!scrollNode || marks.length === 0) {
            setCapsuleOverlay(null);
            return;
        }
        const markedMessageIds = new Set(marks.map((mark) => mark.messageId));
        const ranges = rangesRef.current;
        let numbered: Array<{ id: string; number: number; range: Range; root: Element }> = [];
        let placedLines = '';
        let frame: number | null = null;
        let pending = 0;

        const resolve = () => {
            const marked: Range[] = [];
            const focused: Range[] = [];
            const questions: Range[] = [];
            numbered = [];
            ranges.clear();
            for (const mark of marks) {
                if (mark.anchor.page && mark.anchor.page.kind !== 'ui') continue;
                const pageRoot = mark.anchor.page ? findUiRenderQuoteRoot(scrollNode, mark.messageId, mark.anchor.page.partId) : null;
                const roots = mark.anchor.page ? pageRoot ? [pageRoot] : [] : findChatQuoteRoots(scrollNode, mark.messageId);
                const parts = resolveChatQuoteRanges(roots, mark.anchor);
                if (!parts) continue;
                if (mark.tone === 'question') {
                    questions.push(...parts);
                    continue;
                }
                ranges.set(mark.id, parts);
                marked.push(...parts);
                if (mark.id === focusedMarkId) focused.push(...parts);
                const root = roots.find((candidate) => candidate.contains(parts[0].startContainer));
                if (mark.number !== undefined && root) numbered.push({ id: mark.id, number: mark.number, range: parts[0], root });
            }
            paint(MARK_HIGHLIGHT, owners.marks, marked);
            paint(FOCUS_HIGHLIGHT, owners.focus, focused);
            paint(QUESTION_HIGHLIGHT, owners.marks, questions);
            resizeObserver?.disconnect();
            if (numbered.length === 0) return;
            resizeObserver?.observe(scrollNode);
            if (scrollNode.firstElementChild) resizeObserver?.observe(scrollNode.firstElementChild);
            for (const { root } of numbered) resizeObserver?.observe(root);
        };

        const placeCapsules = (force: boolean) => {
            if (numbered.length === 0) {
                placedLines = '';
                setCapsuleOverlay(null);
                return;
            }
            const box = scrollNode.getBoundingClientRect();
            const left = box.left + scrollNode.clientLeft - scrollNode.scrollLeft;
            const top = box.top + scrollNode.clientTop - scrollNode.scrollTop;
            const anchors = numbered.flatMap(({ id, number, range, root }) => capsuleAnchorOf(id, number, range, root, top) ?? []);
            const lines = anchors.map(({ id, line, column }) => (
                `${id} ${[line.left - left, line.top - top, line.right - left, line.bottom - top, column.left - left, column.right - left]
                    .map((value) => Math.round(value * 10)).join(' ')}`
            )).join('\n');
            if (!force && lines === placedLines) return;
            placedLines = lines;
            const items = quoteCapsulePlacer.place(scrollNode, anchors).map((placement) => ({
                ...placement,
                left: Math.round((placement.left - left) * 100) / 100,
                top: Math.round((placement.top - top) * 100) / 100,
            }));
            setCapsuleOverlay((current) => (
                current?.scrollNode === scrollNode && samePlacements(current.items, items) ? current : { scrollNode, items }
            ));
        };

        const run = (work: number) => {
            if (work === RESOLVE_QUOTES) resolve();
            placeCapsules(work >= PLACE_NUMBERS);
        };

        const schedule = (work: number) => {
            pending = Math.max(pending, work);
            if (frame !== null || pending === 0) return;
            frame = window.requestAnimationFrame(() => {
                const due = pending;
                frame = null;
                pending = 0;
                run(due);
            });
        };

        const workFor = (record: MutationRecord): number => {
            if (isOverlayMutation(record)) return 0;
            if (record.attributeName === 'data-message-id') return RESOLVE_QUOTES;
            if (isInsideMessage(record.target, markedMessageIds)) return record.type === 'attributes' ? PLACE_NUMBERS : RESOLVE_QUOTES;
            const moved = [...record.addedNodes, ...record.removedNodes];
            return moved.some((node) => carriesMessage(node, markedMessageIds)) ? RESOLVE_QUOTES : CHECK_LINES;
        };

        const resizeObserver = 'ResizeObserver' in window ? new ResizeObserver(() => schedule(CHECK_LINES)) : null;
        const observer = new MutationObserver((records) => {
            let work = pending;
            for (const record of records) {
                if (work === RESOLVE_QUOTES) break;
                const needed = workFor(record);
                if (needed === RESOLVE_QUOTES || numbered.length > 0) work = Math.max(work, needed);
            }
            schedule(work);
        });
        const hasNumbers = marks.some((mark) => mark.number !== undefined);
        observer.observe(scrollNode, {
            childList: true,
            subtree: true,
            characterData: true,
            attributeFilter: hasNumbers ? ['data-message-id', 'style', 'class', 'hidden', 'open'] : ['data-message-id'],
        });
        const handleNestedScroll = (event: Event) => {
            if (event.target !== scrollNode && numbered.length > 0) schedule(CHECK_LINES);
        };
        scrollNode.addEventListener('scroll', handleNestedScroll, { capture: true, passive: true });
        run(RESOLVE_QUOTES);

        return () => {
            scrollNode.removeEventListener('scroll', handleNestedScroll, { capture: true });
            observer.disconnect();
            resizeObserver?.disconnect();
            if (frame !== null) window.cancelAnimationFrame(frame);
            ranges.clear();
            paint(MARK_HIGHLIGHT, owners.marks, []);
            paint(FOCUS_HIGHLIGHT, owners.focus, []);
            paint(QUESTION_HIGHLIGHT, owners.marks, []);
        };
    }, [focusedMarkId, marks, owners, scrollNode]);

    React.useEffect(() => {
        const byPart = new Map<string, HtmlRenderMark[]>();
        for (const mark of marks) {
            const partId = mark.anchor.page?.partId;
            if (!partId || mark.anchor.page?.kind === 'ui') continue;
            const forPart = byPart.get(partId) ?? [];
            const pageMark: HtmlRenderMark = {
                id: mark.id,
                anchor: mark.anchor,
                focused: mark.id === focusedMarkId,
                readOnly: mark.readOnly,
            };
            if (mark.number !== undefined) pageMark.number = mark.number;
            forPart.push(pageMark);
            byPart.set(partId, forPart);
        }
        setPageMarks(pageOwner, byPart);
    }, [focusedMarkId, marks, pageOwner]);

    React.useEffect(() => () => setPageMarks(pageOwner, new Map()), [pageOwner]);

    const paintFlash = React.useCallback((ranges: Range[]) => {
        paint(MARK_HIGHLIGHT, owners.flash, ranges);
        paint(FOCUS_HIGHLIGHT, owners.flash, ranges);
    }, [owners]);

    React.useEffect(() => () => {
        if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
        paintFlash([]);
    }, [paintFlash]);

    const reveal = React.useCallback((messageId: string, anchor: ChatQuoteAnchor) => {
        cancelRevealRef.current?.();
        const scrollToMessage = scrollToMessageRef.current;
        const scrollNode = scrollNodeRef.current;
        const generation = ++revealGenerationRef.current;
        let cancelled = false;
        let observer: MutationObserver | null = null;
        let frame: number | null = null;
        const isCurrent = () => !cancelled && generation === revealGenerationRef.current && scrollNode === scrollNodeRef.current;
        const cancel = () => {
            cancelled = true;
            observer?.disconnect();
            if (frame !== null) window.cancelAnimationFrame(frame);
            frame = null;
            for (const event of ['wheel', 'touchstart', 'pointerdown', 'openchamber:frame-scroll']) {
                scrollNode?.removeEventListener(event, cancel);
            }
            scrollNode?.removeEventListener('keydown', cancelOnKey);
            if (cancelRevealRef.current === cancel) cancelRevealRef.current = null;
        };
        const cancelOnKey = (event: KeyboardEvent) => {
            if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key)) cancel();
        };
        cancelRevealRef.current = cancel;
        for (const event of ['wheel', 'touchstart', 'pointerdown', 'openchamber:frame-scroll']) {
            scrollNode?.addEventListener(event, cancel, { passive: true });
        }
        scrollNode?.addEventListener('keydown', cancelOnKey);
        void (async () => {
            const loaded = await loadHistoryUntilMessageRef.current(messageId).catch(() => false);
            if (!loaded || !isCurrent()) return;

            if (anchor.page && anchor.page.kind !== 'ui') {
                const { partId } = anchor.page;
                await scrollToMessage(messageId, { behavior: 'auto' }).catch(() => false);
                for (let attempt = 0; attempt < REVEAL_ATTEMPTS; attempt += 1) {
                    await nextFrame();
                    if (!isCurrent()) return;
                    if (revealPageMark(partId, anchor)) return;
                }
                return;
            }
            const uiRoot = anchor.page && scrollNode ? findUiRenderQuoteRoot(scrollNode, messageId, anchor.page.partId) : null;
            const mounted = uiRoot !== null || (scrollNodeRef.current ? findChatQuoteRoots(scrollNodeRef.current, messageId).length > 0 : false);
            const scrolled = uiRoot !== null || await scrollToMessage(messageId, { behavior: 'auto' }).catch(() => false);
            if (!isCurrent() || !scrollNode) return;
            if (!scrolled && !mounted) return;
            let steps = 0;
            const tryReveal = () => {
                frame = null;
                if (!isCurrent()) { cancel(); return; }
                const pageRoot = anchor.page ? findUiRenderQuoteRoot(scrollNode, messageId, anchor.page.partId) : null;
                const roots = anchor.page ? pageRoot ? [pageRoot] : [] : findChatQuoteRoots(scrollNode, messageId);
                if (roots.length === 0 || roots.some((root) => root.querySelector('[data-chat-quote-pending]'))) return;
                const parts = resolveChatQuoteRanges(roots, anchor);
                if (!parts && steps < REVEAL_ATTEMPTS && messageContinuesBelow(scrollNode, messageId)) {
                    dispatchNavigationRelease(scrollNode);
                    scrollToNextSlice(scrollNode, messageId);
                    steps += 1;
                    return;
                }
                cancel();
                if (!parts) return;
                parts[0].startContainer.parentElement?.scrollIntoView({ block: 'center', inline: 'nearest' });
                if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
                paintFlash(parts);
                flashTimerRef.current = window.setTimeout(() => {
                    flashTimerRef.current = null;
                    paintFlash([]);
                }, FLASH_DURATION_MS);
            };
            const selector = `[data-message-id="${CSS.escape(messageId)}"]`;
            const pageSelector = anchor.page?.kind === 'ui'
                ? `[data-ui-render-message="${CSS.escape(messageId)}"][data-ui-render-part="${CSS.escape(anchor.page.partId)}"]`
                : null;
            observer = new MutationObserver((records) => {
                if (frame !== null) return;
                const relevant = records.some((record) => {
                    const element = record.target instanceof Element ? record.target : record.target.parentElement;
                    if (pageSelector && element?.closest(pageSelector)) return true;
                    const message = element?.closest('[data-message-id]');
                    if (message?.getAttribute('data-message-id') === messageId) return true;
                    return [...record.addedNodes].some((node) => node instanceof Element
                        && (node.matches(selector) || node.querySelector(selector)
                            || (pageSelector && (node.matches(pageSelector) || node.querySelector(pageSelector)))));
                });
                if (relevant) frame = window.requestAnimationFrame(tryReveal);
            });
            observer.observe(scrollNode, { childList: true, subtree: true, characterData: true });
            tryReveal();
        })().finally(() => { if (!observer) cancel(); });
    }, [paintFlash]);

    React.useEffect(() => {
        store.setRevealHandler(reveal);
        return () => {
            revealGenerationRef.current += 1;
            store.setRevealHandler(null);
        };
    }, [reveal, store]);

    const openMark = popover ? marks.find((mark) => mark.id === popover.markId) ?? null : null;
    const editingRef = React.useRef(editing);
    editingRef.current = editing && !openMark?.readOnly;
    const saveEditRef = React.useRef<() => boolean>(null);
    useCommentEditorSave((editing && openMark && !openMark.readOnly && openMark.draftTarget) || null, saveEditRef);
    const popoverRef = React.useRef(popover);
    popoverRef.current = popover;
    const openTimerRef = React.useRef<number | null>(null);
    const closeTimerRef = React.useRef<number | null>(null);
    const popoverElementRef = React.useRef<HTMLDivElement>(null);

    const isInPopoverCorridor = React.useCallback((x: number, y: number): boolean => {
        const open = popoverRef.current;
        const parts = open ? rangesRef.current.get(open.markId) : null;
        const box = popoverElementRef.current?.getBoundingClientRect();
        if (!parts || !box) return false;
        const mark = boundsOf(parts);
        return x >= Math.min(mark.left, box.left) - CORRIDOR_PADDING_PX
            && x <= Math.max(mark.right, box.right) + CORRIDOR_PADDING_PX
            && y >= Math.min(mark.top, box.top) - CORRIDOR_PADDING_PX
            && y <= Math.max(mark.bottom, box.bottom) + CORRIDOR_PADDING_PX;
    }, []);

    const clearTimers = React.useCallback(() => {
        if (openTimerRef.current !== null) window.clearTimeout(openTimerRef.current);
        if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
        openTimerRef.current = null;
        closeTimerRef.current = null;
    }, []);

    const closePopover = React.useCallback(() => {
        clearTimers();
        setPopover(null);
        setEditing(false);
    }, [clearTimers]);

    const dismissPopover = React.useCallback((): boolean => {
        if (editingRef.current && saveEditRef.current?.() === false) return false;
        closePopover();
        return true;
    }, [closePopover]);

    React.useEffect(() => onPageMarkClick((click) => {
        if (!click.markId) {
            if (popoverRef.current?.measure && !editingRef.current) closePopover();
            return;
        }
        if (!marksRef.current.some((mark) => mark.id === click.markId && mark.anchor.page?.partId === click.partId)) return;
        const wasOpen = popoverRef.current?.markId === click.markId;
        if (!dismissPopover() || wasOpen) return;
        setPopover({ markId: click.markId, rect: click.measure(), measure: click.measure, portal: click.portalTarget });
    }), [closePopover, dismissPopover]);

    const showPopover = React.useCallback((markId: string) => {
        const parts = rangesRef.current.get(markId);
        if (!parts) return;
        setEditing(false);
        setPopover({ markId, rect: boundsOf(parts) });
    }, []);

    const jumpToOwnerMessage = React.useCallback((messageId: string) => {
        void (async () => {
            await loadHistoryUntilMessageRef.current(messageId).catch(() => false);
            await scrollToMessageRef.current(messageId, { behavior: 'auto' }).catch(() => false);
            closePopover();
        })();
    }, [closePopover]);

    const scheduleClose = React.useCallback(() => {
        if (openTimerRef.current !== null) window.clearTimeout(openTimerRef.current);
        openTimerRef.current = null;
        if (editingRef.current || !popoverRef.current || closeTimerRef.current !== null) return;
        closeTimerRef.current = window.setTimeout(() => {
            closeTimerRef.current = null;
            if (!editingRef.current) setPopover(null);
        }, POPOVER_CLOSE_DELAY_MS);
    }, []);

    React.useEffect(() => {
        if (popover && !openMark) closePopover();
    }, [closePopover, openMark, popover]);

    React.useEffect(() => clearTimers, [clearTimers]);

    React.useEffect(() => {
        if (!scrollNode || marks.length === 0) return;
        let lastPointerType = 'mouse';

        const handlePointerDown = (event: PointerEvent) => {
            lastPointerType = event.pointerType;
        };

        const handlePointerMove = (event: PointerEvent) => {
            if (event.pointerType !== 'mouse' || event.buttons !== 0 || editingRef.current) return;
            const hit = capsuleMarkIdAt(event.target) ?? markAtPoint(rangesRef.current, event.clientX, event.clientY);
            if (!hit || popoverRef.current?.markId === hit) {
                if (openTimerRef.current !== null) window.clearTimeout(openTimerRef.current);
                openTimerRef.current = null;
                return;
            }
            if (openTimerRef.current !== null) window.clearTimeout(openTimerRef.current);
            openTimerRef.current = window.setTimeout(() => {
                openTimerRef.current = null;
                showPopover(hit);
            }, POPOVER_OPEN_DELAY_MS);
        };

        const handleClick = (event: MouseEvent) => {
            const capsuleMark = capsuleMarkIdAt(event.target);
            if (capsuleMark) {
                event.preventDefault();
                event.stopPropagation();
                const wasOpen = popoverRef.current?.markId === capsuleMark;
                if (dismissPopover() && !wasOpen) showPopover(capsuleMark);
                return;
            }
            if (window.getSelection()?.isCollapsed === false) return;
            const hit = markAtPoint(rangesRef.current, event.clientX, event.clientY);
            if (!hit) return;
            if (lastPointerType === 'mouse') {
                const mark = marksRef.current.find((candidate) => candidate.id === hit);
                if (!mark?.readOnly) return;
            }
            const wasOpen = popoverRef.current?.markId === hit;
            if (dismissPopover() && !wasOpen) showPopover(hit);
        };

        scrollNode.addEventListener('pointerdown', handlePointerDown);
        scrollNode.addEventListener('pointermove', handlePointerMove);
        scrollNode.addEventListener('click', handleClick);
        return () => {
            scrollNode.removeEventListener('pointerdown', handlePointerDown);
            scrollNode.removeEventListener('pointermove', handlePointerMove);
            scrollNode.removeEventListener('click', handleClick);
        };
    }, [dismissPopover, marks.length, scrollNode, showPopover]);

    const openMarkId = popover?.markId ?? null;
    React.useEffect(() => {
        if (!openMarkId) return;
        let frame: number | null = null;
        let refusedOutOfView = false;
        const follow = () => {
            if (frame !== null) return;
            frame = window.requestAnimationFrame(() => {
                frame = null;
                const parts = rangesRef.current.get(openMarkId);
                const rect = parts ? boundsOf(parts) : popoverRef.current?.measure?.();
                if (!rect) {
                    if (!refusedOutOfView) refusedOutOfView = !dismissPopover();
                    return;
                }
                refusedOutOfView = false;
                setPopover((current) => (current && current.markId === openMarkId ? { ...current, rect } : current));
            });
        };
        const handlePointerMove = (event: PointerEvent) => {
            if (event.pointerType !== 'mouse' || editingRef.current || popoverRef.current?.measure) return;
            if ((event.target instanceof Node && popoverElementRef.current?.contains(event.target))
                || capsuleMarkIdAt(event.target) === openMarkId
                || isInPopoverCorridor(event.clientX, event.clientY)
                || markAtPoint(rangesRef.current, event.clientX, event.clientY) === openMarkId) {
                clearTimers();
            } else {
                scheduleClose();
            }
        };
        const handlePressOutside = (event: PointerEvent) => {
            if (event.target instanceof Node && popoverElementRef.current?.contains(event.target)) {
                clearTimers();
                return;
            }
            if (capsuleMarkIdAt(event.target) === openMarkId) return;
            if (markAtPoint(rangesRef.current, event.clientX, event.clientY) === openMarkId) return;
            dismissPopover();
        };
        document.addEventListener('scroll', follow, { capture: true, passive: true });
        window.addEventListener('resize', follow);
        document.addEventListener('pointerdown', handlePressOutside);
        document.addEventListener('pointermove', handlePointerMove, { capture: true, passive: true });
        return () => {
            if (frame !== null) window.cancelAnimationFrame(frame);
            document.removeEventListener('scroll', follow, { capture: true });
            window.removeEventListener('resize', follow);
            document.removeEventListener('pointerdown', handlePressOutside);
            document.removeEventListener('pointermove', handlePointerMove, { capture: true });
        };
    }, [clearTimers, dismissPopover, isInPopoverCorridor, openMarkId, scheduleClose]);

    const capsules = capsuleOverlay?.scrollNode === scrollNode
        ? capsuleOverlay.items.flatMap((item) => {
            const mark = marks.find((candidate) => candidate.id === item.id);
            return mark?.number === item.number ? [{ ...item, comment: mark.comment }] : [];
        })
        : [];
    const overlay = scrollNode && capsules.length > 0 ? createPortal(
        // oxlint-disable-next-line openchamber/no-physical-sides -- the capsules stand at measured coordinates
        <div data-chat-quote-overlay="" className="pointer-events-none absolute top-0 left-0 z-[15] size-0">
            {capsules.map(({ id, number, width, left, top, comment }) => (
                <button
                    key={id}
                    type="button"
                    data-chat-quote-capsule=""
                    data-mark-id={id}
                    className={cn(CHAT_QUOTE_CAPSULE_CLASS, 'pointer-events-auto absolute cursor-pointer')}
                    style={{ left, top, width, minWidth: 0, minHeight: 0 }}
                    aria-label={comment ? `${number}: ${comment}` : undefined}
                >
                    {number}
                </button>
            ))}
        </div>,
        scrollNode,
    ) : null;
    const ownerMessageId = openMark?.readOnly ? openMark.ownerMessageId : undefined;
    const popoverElement = popover && openMark ? (
        <ChatQuoteMarkPopover
            ref={popoverElementRef}
            saveEditRef={saveEditRef}
            anchorRect={popover.rect}
            portalTarget={popover.portal}
            number={openMark.readOnly ? undefined : openMark.number}
            readOnly={openMark.readOnly}
            comment={openMark.comment}
            editing={openMark.readOnly ? false : editing}
            onEditingChange={(next) => {
                if (!openMark.readOnly) setEditing(next);
            }}
            onSave={openMark.readOnly ? undefined : openMark.updateComment}
            onRemove={openMark.readOnly ? undefined : () => {
                openMark.remove?.();
                closePopover();
            }}
            onJumpToMessage={ownerMessageId ? () => jumpToOwnerMessage(ownerMessageId) : undefined}
        />
    ) : null;
    if (!overlay && !popoverElement) return null;
    return <>{overlay}{popoverElement}</>;
});

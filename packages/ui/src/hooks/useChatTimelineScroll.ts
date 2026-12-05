import { onNextFrame } from '@/lib/timing/onNextFrame';
import React from 'react';

import { MessageFreshnessDetector } from '@/lib/messageFreshness';
import { useActiveTurnSpy } from './useActiveTurnSpy';
import { cancelWhenLayoutSettled, isLayoutAnimating, onLayoutAnimationStart, onWidthDragStart, runWhenLayoutSettled } from '@/lib/layoutAnimation';
import { createKeyboardFollowGlide, type KeyboardFollowGlide } from '@/components/chat/lib/scroll/keyboardFollowGlide';
import { retireScrollContent } from '@/components/chat/lib/scroll/retireScrollContent';
import {
    ANCHOR_HOLD_MAX_FRAMES,
    ANCHOR_HOLD_STABLE_FRAMES,
    highlightLinkedMessage,
    messageFocusTarget,
    messageLinkOffsetTop,
    type MessageViewportAnchor,
    type PositionTarget,
    type ViewportAnchorAlignment,
} from '@/components/chat/lib/scroll/messageViewportAnchor';
import { canRestoreDesktopScrollFromFullHistory, captureScrollOnStorageFlush, readSessionScrollPosition, rememberSessionViewport } from '@/components/chat/lib/scroll/sessionScrollMemory';
import {
    isWaitingPageRevealPending,
    pendingWaitingPageID,
    releaseWaitingPageRevealOutside,
    subscribeRequestReveal,
    takeWaitingPageReveal,
} from '@/sync/request-reveal';
import {
    peekMessageFocus,
    releaseMessageFocusOutside,
    settleMessageFocus,
    subscribeMessageFocus,
    markMessageFocusShown,
} from '@/lib/router/messageFocus';
import { isMobileSurfaceRuntime } from '@/lib/runtimeSurface';
import type { TimelineRevealGate } from '@/components/chat/timelineRevealGate';
import type { UseChatTimelineControllerResult } from '@/components/chat/hooks/useChatTimelineController';
import {
    getRowBottom,
    lastRowBelowView,
    resolveTimelineIsAtEnd,
    TIMELINE_FOLLOW_REARM_THRESHOLD_PX,
    type TimelineListMeasurementState,
    type TimelineScrollMode,
} from '@/components/chat/lib/scroll/timelineScrollAnchoring';
import { followScrollBehavior, pinEndAtRest, prefersReducedMotion, resolvePageRevealTarget } from '@/components/chat/lib/scroll/followScroll';
import { answeredIn, anchorAfterLastContent, createTurnAnchorMemory, followsTurn, hasFailedAnswer, lastTurnHasPrompt, lastTurnId, holdAnchoredEnd, jumpTo, markHeldAnchor, notePointer, onOwnTurn, stopJumpSlide, syncTurnAnchor, takeHeldAnchor, takeNewPromptTurn } from '@/components/chat/lib/scroll/turnAnchor';
import {
    isFollowReleaseKey,
    isMiddleButtonPan,
    nestedScrollableConsumesWheelUp,
    onFrameScroll,
    dispatchPageWaiting,
    findWaitingPage,
    onPageWaiting,
    onRowExpand,
    onTabStep,
} from '@/components/chat/lib/scroll/timelineScrollIntent';

export interface TimelineListHandle {
    getState: () => TimelineListMeasurementState & {
        readonly scroll: number;
        readonly contentLength: number;
        readonly listen?: (
            listenerType: 'totalSize',
            callback: (value: number) => void,
        ) => () => void;
    };
    getScrollableNode: () => HTMLElement | null;
    readonly rows?: () => readonly unknown[];
    readonly releaseEnd?: () => void;
    readonly resumeEnd?: () => void;
    scrollToEnd: (options?: { animated?: boolean }) => unknown;
    scrollToOffset: (params: { offset: number; animated?: boolean }) => unknown;
    scrollToIndex: (params: {
        index: number;
        animated?: boolean;
        viewPosition?: number;
        viewOffset?: number;
    }) => unknown;
}

export type LinkedMessageState = 'exists' | 'missing' | 'unknown';

interface TimelineAnchorHandle {
    alignViewportAnchor: (anchor: MessageViewportAnchor) => ViewportAnchorAlignment;
}

interface UseChatTimelineScrollOptions {
    currentSessionId: string | null;
    currentSessionKey: string | null;
    composerOverlayHeight: number;
    messageListRef: React.RefObject<TimelineAnchorHandle | null>;
    loadHistoryUntilMessage?: UseChatTimelineControllerResult['loadHistoryUntilMessage'];
    checkLinkedMessage?: (messageId: string) => Promise<LinkedMessageState>;
    onLinkedMessageMissing?: () => void;
    sessionIsWorking: boolean;
    pinned?: boolean;
    revealGate?: TimelineRevealGate | null;
    onActiveTurnChange?: (turnId: string | null) => void;
}

interface UseChatTimelineScrollResult {
    scrollRef: React.RefObject<HTMLDivElement | null>;
    scrollNode: HTMLDivElement | null;
    isPinned: boolean;
    registerList: (list: TimelineListHandle | null, sessionKey?: string) => void;
    captureOutgoingPosition: () => void;
    onIsAtEndChange: (isAtEnd: boolean) => void;
    onListMetricsChange: (metrics: { readonly headerSize: number; readonly footerSize: number }) => void;
    onManualNavigation: () => void;
    takeViewport: () => void;
    onTimelineDataChange: () => void;
    showScrollButton: boolean;
    userOwnsScroll: boolean;
    nearContentStart: boolean;
    isFollowingProgrammatically: boolean;
    goToBottom: (mode?: 'instant' | 'smooth') => void;
    scrollToBottomOnSend: () => void;
    restoreSnapshot: () => Promise<boolean>;
}

const SHOW_SCROLL_BUTTON_DELAY_MS = 150;
const ANIMATION_END_CORRECTION_MAX_PX = 64;
const REMEMBERED_POSITION_REVEAL_WAIT_MS = 800;
const REMEMBERED_POSITION_HISTORY_BATCHES = 3;
const SEND_WINDOW_MS = 2000;
const TURN_END_GLIDE_WINDOW_MS = 1000;
const LOAD_OLDER_REACH_VIEWPORTS = 2;
const PAGE_REVEAL_SETTLE_MS = 1500;

export const useChatTimelineScroll = ({
    currentSessionId,
    currentSessionKey,
    composerOverlayHeight,
    messageListRef,
    loadHistoryUntilMessage,
    checkLinkedMessage,
    onLinkedMessageMissing,
    sessionIsWorking,
    pinned = false,
    revealGate = null,
    onActiveTurnChange,
}: UseChatTimelineScrollOptions): UseChatTimelineScrollResult => {
    const sessionIsWorkingRef = React.useRef(sessionIsWorking);
    sessionIsWorkingRef.current = sessionIsWorking;
    const sendUntilRef = React.useRef(0);
    const turnEndGlideUntilRef = React.useRef(0);
    const workingSessionRef = React.useRef({ key: currentSessionKey, working: sessionIsWorking });
    React.useLayoutEffect(() => {
        const previous = workingSessionRef.current;
        workingSessionRef.current = { key: currentSessionKey, working: sessionIsWorking };
        if (previous.key !== currentSessionKey) {
            turnEndGlideUntilRef.current = 0;
        } else if (previous.working && !sessionIsWorking) {
            turnEndGlideUntilRef.current = performance.now() + TURN_END_GLIDE_WINDOW_MS;
            anchorTurnRef.current();
        }
    }, [currentSessionKey, sessionIsWorking]);
    const isTurnRunning = () => sessionIsWorkingRef.current || performance.now() < sendUntilRef.current;
    const isLive = () => isTurnRunning() || performance.now() < turnEndGlideUntilRef.current;
    const scrollRef = React.useRef<HTMLDivElement | null>(null);
    const listRef = React.useRef<TimelineListHandle | null>(null);

    const [scrollNode, setScrollNode] = React.useState<HTMLDivElement | null>(null);
    const [showScrollButton, setShowScrollButton] = React.useState(false);
    const [isPinned, setIsPinned] = React.useState(true);
    const [isFollowingProgrammatically, setIsFollowingProgrammatically] = React.useState(false);
    const [userOwnsScroll, setUserOwnsScroll] = React.useState(false);
    const [nearContentStart, setNearContentStart] = React.useState(true);
    const userOwnsScrollRef = React.useRef(userOwnsScroll);
    userOwnsScrollRef.current = userOwnsScroll;

    const modeRef = React.useRef<TimelineScrollMode>('following-end');
    const isAtEndRef = React.useRef(true);
    const pinnedThroughAnimationRef = React.useRef(false);
    const animationEndCorrectionRef = React.useRef(0);
    const userGenerationRef = React.useRef(0);
    const liveFollowGenerationRef = React.useRef<number | null>(0);
    const showButtonTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

    const composerOverlayHeightRef = React.useRef(composerOverlayHeight);
    composerOverlayHeightRef.current = composerOverlayHeight;
    const followGlideRef = React.useRef<KeyboardFollowGlide | null>(null);
    const followGlideHeld = () => followGlideRef.current?.isHeld() === true;
    const pendingSendRef = React.useRef<{ sessionKey: string | null; lastTurnId: string | null; busy: boolean; until: number } | null>(null);
    const followStoppedAtGenerationRef = React.useRef<number | null>(null);
    const rowExpandReleaseRef = React.useRef<{ generation: number; grew: boolean } | null>(null);
    const revealedPagesRef = React.useRef(new Set<string>());
    const pageRevealRef = React.useRef<{ pageId: string | null; block: HTMLElement; generation: number; until: number } | null>(null);
    const listFooterSizeRef = React.useRef(0);
    const anchorTurnRef = React.useRef<() => void>(() => {});
    const releaseFollowAtStopRef = React.useRef<(offerEnd?: boolean) => void>(() => {});
    const onListMetricsChange = React.useCallback((metrics: { readonly headerSize: number; readonly footerSize: number }) => {
        listFooterSizeRef.current = Number.isFinite(metrics.footerSize) ? metrics.footerSize : 0;
        anchorTurnRef.current();
    }, []);
    const currentSessionKeyRef = React.useRef(currentSessionKey);
    currentSessionKeyRef.current = currentSessionKey;
    const loadHistoryUntilMessageRef = React.useRef(loadHistoryUntilMessage);
    loadHistoryUntilMessageRef.current = loadHistoryUntilMessage;
    const onLinkedMessageMissingRef = React.useRef(onLinkedMessageMissing);
    onLinkedMessageMissingRef.current = onLinkedMessageMissing;
    const checkLinkedMessageRef = React.useRef(checkLinkedMessage);
    checkLinkedMessageRef.current = checkLinkedMessage;
    const currentSessionIdRef = React.useRef(currentSessionId);
    currentSessionIdRef.current = currentSessionId;

    const cancelShowButtonTimer = React.useCallback(() => {
        if (showButtonTimerRef.current !== null) {
            clearTimeout(showButtonTimerRef.current);
            showButtonTimerRef.current = null;
        }
    }, []);

    const hideScrollButton = React.useCallback(() => {
        cancelShowButtonTimer();
        setShowScrollButton(false);
    }, [cancelShowButtonTimer]);

    const scheduleShowScrollButton = React.useCallback(() => {
        if (showButtonTimerRef.current !== null) return;
        showButtonTimerRef.current = setTimeout(() => {
            showButtonTimerRef.current = null;
            setShowScrollButton(true);
        }, SHOW_SCROLL_BUTTON_DELAY_MS);
    }, []);

    const onManualNavigation = React.useCallback(() => {
        if (scrollRef.current) stopJumpSlide(scrollRef.current);
        userGenerationRef.current += 1;
        modeRef.current = 'free-scrolling';
        liveFollowGenerationRef.current = null;
        setUserOwnsScroll(true);
        listRef.current?.releaseEnd?.();
        const linkRequest = peekMessageFocus(currentSessionIdRef.current, pinned);
        if (linkRequest) settleMessageFocus(linkRequest);
        const listState = listRef.current?.getState();
        const atEndNow = listState ? resolveTimelineIsAtEnd(listState) : isAtEndRef.current;
        isAtEndRef.current = atEndNow;
        if (!atEndNow) {
            setIsPinned(false);
            cancelShowButtonTimer();
            setShowScrollButton(true);
        }
    }, [cancelShowButtonTimer, pinned]);

    const isLiveFollowActive = React.useCallback(() => (
        liveFollowGenerationRef.current === userGenerationRef.current
    ), []);

    const listSessionKeyRef = React.useRef<string | null>(null);
    const restoreRef = React.useRef<{ cancel: () => void } | null>(null);
    const restoredEntryKeyRef = React.useRef<string | null>(null);
    const handledEntryRef = React.useRef<{ key: string; node: WeakRef<HTMLDivElement> } | null>(null);
    const linkServedRef = React.useRef<{ key: string; serial: number } | null>(null);

    const takeViewport = React.useCallback(() => { restoreRef.current?.cancel(); onManualNavigation(); }, [onManualNavigation]);
    const [turnAnchorMemory] = React.useState(createTurnAnchorMemory);

    const rememberOutgoingPosition = React.useCallback((node: HTMLElement, list: TimelineListHandle | null) => {
        const sessionKey = listSessionKeyRef.current;
        if (!sessionKey || handledEntryRef.current?.key !== sessionKey || restoreRef.current) return;
        const state = list?.getState();
        if (!state || state.scrollLength <= 0) return;
        const atEnd = (modeRef.current === 'following-end' && isAtEndRef.current)
            || resolveTimelineIsAtEnd(state);
        rememberSessionViewport(sessionKey, node, atEnd);
        markHeldAnchor(node, atEnd && !userOwnsScrollRef.current);
        turnAnchorMemory.capture(sessionKey, node, (atEnd && !userOwnsScrollRef.current) || followStoppedAtGenerationRef.current === userGenerationRef.current);
    }, [turnAnchorMemory]);

    const captureOutgoingPosition = React.useCallback(() => {
        if (scrollRef.current) rememberOutgoingPosition(scrollRef.current, listRef.current);
    }, [rememberOutgoingPosition]);

    React.useEffect(() => captureScrollOnStorageFlush(captureOutgoingPosition), [captureOutgoingPosition]);
    const resumeFollow = React.useCallback(() => {
        isAtEndRef.current = true;
        setIsPinned(true);
        setUserOwnsScroll(false);
        listRef.current?.resumeEnd?.();
        modeRef.current = 'following-end';
        liveFollowGenerationRef.current = userGenerationRef.current;
        followStoppedAtGenerationRef.current = null;
        hideScrollButton();
    }, [hideScrollButton]);
    const goToBottomReassertTimersRef = React.useRef<Array<ReturnType<typeof setTimeout>>>([]);
    const clearGoToBottomReasserts = React.useCallback(() => {
        for (const timer of goToBottomReassertTimersRef.current) clearTimeout(timer);
        goToBottomReassertTimersRef.current = [];
    }, []);
    const jumpToEnd = React.useCallback((mode: 'instant' | 'smooth') => {
        resumeFollow();
        pageRevealRef.current = null;
        void listRef.current?.scrollToEnd({ animated: mode === 'smooth' });
        clearGoToBottomReasserts();
        const generation = userGenerationRef.current;
        for (const delay of [150, 400, 800]) {
            goToBottomReassertTimersRef.current.push(setTimeout(() => {
                if (userGenerationRef.current !== generation) return;
                if (modeRef.current !== 'following-end') return;
                const state = listRef.current?.getState();
                if (state && resolveTimelineIsAtEnd(state)) return;
                void listRef.current?.scrollToEnd({ animated: false });
            }, delay));
        }
    }, [clearGoToBottomReasserts, resumeFollow]);

    const goToBottom = React.useCallback((mode: 'instant' | 'smooth' = 'instant') => jumpToEnd(mode), [jumpToEnd]);

    const focusEnd = React.useCallback(() => {
        takeViewport();
        goToBottom();
    }, [goToBottom, takeViewport]);

    const scrollToBottomOnSend = React.useCallback(() => {
        const node = scrollRef.current;
        const until = performance.now() + SEND_WINDOW_MS;
        sendUntilRef.current = until;
        pendingSendRef.current = {
            sessionKey: node ? currentSessionKeyRef.current : null,
            lastTurnId: node ? lastTurnId(node) : null,
            busy: sessionIsWorkingRef.current,
            until,
        };
    }, []);

    const anchorTurnFrameRef = React.useRef<number | null>(null);
    const holdAnchoredTurn = React.useCallback(() => {
        const node = scrollRef.current;
        if (node && isLive() && !userOwnsScrollRef.current && isAtEndRef.current && modeRef.current === 'following-end' && !followGlideHeld()) holdAnchoredEnd(node);
    }, []);
    const placeTurnAtTop = React.useCallback((node: HTMLElement, anchorTop: number | null) => {
        restoreRef.current?.cancel();
        clearGoToBottomReasserts();
        pageRevealRef.current = null;
        sendUntilRef.current = performance.now() + SEND_WINDOW_MS;
        resumeFollow();
        const end = Math.max(0, node.scrollHeight - node.clientHeight);
        const target = Math.max(0, Math.min(end, anchorTop ?? end));
        if (Math.abs(target - node.scrollTop) > 1) jumpTo(node, target, !prefersReducedMotion(), holdAnchoredTurn);
    }, [clearGoToBottomReasserts, holdAnchoredTurn, resumeFollow]);
    const applyTurnAnchor = React.useCallback(() => {
        anchorTurnFrameRef.current = null;
        const node = scrollRef.current;
        if (!node) return;
        let pending = pendingSendRef.current;
        if (pending && ((pending.sessionKey !== null && pending.sessionKey !== currentSessionKeyRef.current) || (performance.now() > pending.until && (pending.busy || !sessionIsWorkingRef.current)))) {
            pendingSendRef.current = null;
            pending = null;
        }
        const sessionId = currentSessionIdRef.current;
        if (sessionId && hasFailedAnswer(sessionId)) turnAnchorMemory.fail(currentSessionKeyRef.current, sessionId, node);
        const arrived = pending !== null && lastTurnId(node) !== pending.lastTurnId && followsTurn(node, pending.lastTurnId) && lastTurnHasPrompt(node);
        const ownPrompt = takeNewPromptTurn(node) && ((isAtEndRef.current && !userOwnsScrollRef.current) || followStoppedAtGenerationRef.current === userGenerationRef.current);
        const sent = ownPrompt || arrived;
        if (arrived) pendingSendRef.current = null;
        const anchorTop = syncTurnAnchor(node, sent, sessionIsWorkingRef.current && !widthResizingRef.current, followGlideHeld());
        if (sent) placeTurnAtTop(node, anchorTop);
        else if (anchorTop !== null) holdAnchoredTurn();
    }, [holdAnchoredTurn, placeTurnAtTop, turnAnchorMemory]);
    React.useEffect(() => onOwnTurn((sessionId, phase) => {
        const node = scrollRef.current;
        if (!node || sessionId !== currentSessionIdRef.current) return;
        if (phase === 'failed') turnAnchorMemory.fail(currentSessionKeyRef.current, sessionId, node);
        else if (answeredIn(node)) placeTurnAtTop(node, anchorAfterLastContent(node));
    }), [placeTurnAtTop, turnAnchorMemory]);
    React.useEffect(() => {
        if (!scrollNode) return;
        const note = () => notePointer(scrollNode);
        scrollNode.addEventListener('pointerdown', note, { capture: true, passive: true });
        return () => scrollNode.removeEventListener('pointerdown', note, { capture: true });
    }, [scrollNode]);
    const anchorTurn = React.useCallback(() => {
        holdAnchoredTurn();
        anchorTurnFrameRef.current ??= window.requestAnimationFrame(applyTurnAnchor);
    }, [applyTurnAnchor, holdAnchoredTurn]);
    anchorTurnRef.current = anchorTurn;

    const holdRememberedPosition = React.useCallback(() => {
        clearGoToBottomReasserts();
        modeRef.current = 'free-scrolling';
        liveFollowGenerationRef.current = null;
        isAtEndRef.current = false;
        userOwnsScrollRef.current = true;
        setIsPinned(false);
        setUserOwnsScroll(true);
        cancelShowButtonTimer();
        setShowScrollButton(true);
    }, [cancelShowButtonTimer, clearGoToBottomReasserts]);

    const settleLinkTarget = React.useCallback((target: PositionTarget) => {
        if (target.kind !== 'link') return;
        settleMessageFocus(target.request);
        linkServedRef.current = null;
    }, []);

    const startPositionRestore = React.useCallback((
        target: PositionTarget,
        node: HTMLElement,
        releaseReveal: (() => void) | null,
    ): boolean => {
        const { anchor } = target;
        const first = messageListRef.current?.alignViewportAnchor(anchor) ?? 'missing';
        if (first === 'missing') return false;
        holdRememberedPosition();

        let frame: number | null = null;
        let frames = 0;
        let stable = first === 'aligned' ? 1 : 0;
        let readyStable = 0;
        let settled = false;
        let finished = false;
        const settle = () => {
            if (settled) return;
            settled = true;
            releaseReveal?.();
            if (target.kind === 'link') {
                highlightLinkedMessage(node, anchor.messageId);
                markMessageFocusShown(target.request);
            }
        };
        const finish = () => {
            if (finished) return;
            finished = true;
            if (frame !== null) window.cancelAnimationFrame(frame);
            node.removeEventListener('wheel', onInput);
            node.removeEventListener('touchstart', onInput);
            node.removeEventListener('pointerdown', onInput);
            node.removeEventListener('keydown', onInput);
            if (restoreRef.current === restore) restoreRef.current = null;
            releaseReveal?.();
        };
        const onInput = () => {
            settleLinkTarget(target);
            finish();
        };
        const restore = { cancel: finish };
        restoreRef.current?.cancel();
        restoreRef.current = restore;
        node.addEventListener('wheel', onInput, { passive: true });
        node.addEventListener('touchstart', onInput, { passive: true });
        node.addEventListener('pointerdown', onInput, { passive: true });
        node.addEventListener('keydown', onInput);

        const step = () => {
            frame = null;
            if (finished || scrollRef.current !== node) {
                finish();
                return;
            }
            const result = messageListRef.current?.alignViewportAnchor(anchor) ?? 'missing';
            frames += 1;
            stable = result === 'aligned' ? stable + 1 : 0;
            if (stable >= 2) settle();
            const loading = node.querySelector(`[data-message-id="${CSS.escape(anchor.messageId)}"] [data-chat-quote-pending]`) !== null;
            readyStable = result === 'aligned' && !loading ? readyStable + 1 : 0;
            if (result === 'missing' || readyStable >= ANCHOR_HOLD_STABLE_FRAMES || frames >= ANCHOR_HOLD_MAX_FRAMES) {
                finish();
                return;
            }
            frame = window.requestAnimationFrame(step);
        };
        frame = window.requestAnimationFrame(step);
        return true;
    }, [holdRememberedPosition, messageListRef, settleLinkTarget]);

    const showTargetFromOlderHistory = React.useCallback((
        target: PositionTarget,
        sessionKey: string,
        gate: TimelineRevealGate | null,
    ) => {
        const isLink = target.kind === 'link';
        const guestRequest = isLink && target.request.source === 'guest' ? target.request : null;
        const reportMissing = () => {
            settleLinkTarget(target);
            if (guestRequest) goToBottom();
            else onLinkedMessageMissingRef.current?.();
        };
        const loadHistoryUntil = loadHistoryUntilMessageRef.current;
        if (!loadHistoryUntil) {
            if (isLink) reportMissing();
            return;
        }
        if (!isLink && isMobileSurfaceRuntime()) return;
        const releaseReveal = gate?.hold() ?? null;
        gate?.extendCap(REMEMBERED_POSITION_REVEAL_WAIT_MS);
        const generation = userGenerationRef.current;
        let cancelled = false;
        const isCurrent = () => !cancelled && (!guestRequest || peekMessageFocus(guestRequest.sessionId) === guestRequest);
        const search = {
            cancel: () => {
                cancelled = true;
                releaseReveal?.();
            },
        };
        restoreRef.current?.cancel();
        restoreRef.current = search;
        const checkLinked = isLink || canRestoreDesktopScrollFromFullHistory() ? checkLinkedMessageRef.current : undefined;
        const unknown: LinkedMessageState = 'unknown';
        const existence: Promise<LinkedMessageState> = checkLinked
            ? checkLinked(target.anchor.messageId).catch(() => unknown)
            : Promise.resolve(unknown);
        void existence
            .then((state) => {
                if (!isCurrent() || state === 'missing') return false;
                const searchAllHistory = (isLink && !guestRequest) || state === 'exists';
                const maxBatches = searchAllHistory ? Number.POSITIVE_INFINITY : REMEMBERED_POSITION_HISTORY_BATCHES;
                return loadHistoryUntil(target.anchor.messageId, { maxBatches, shouldContinue: isCurrent });
            })
            .catch(() => false)
            .then((found) => {
                if (restoreRef.current === search) restoreRef.current = null;
                const node = scrollRef.current;
                const sameSession = isCurrent()
                    && currentSessionKeyRef.current === sessionKey
                    && listSessionKeyRef.current === sessionKey;
                if (!sameSession) {
                    releaseReveal?.();
                    return;
                }
                if (!found) {
                    if (isLink) reportMissing();
                    releaseReveal?.();
                    return;
                }
                if (userGenerationRef.current !== generation) {
                    settleLinkTarget(target);
                    releaseReveal?.();
                    return;
                }
                if (!node || !startPositionRestore(target, node, releaseReveal)) {
                    releaseReveal?.();
                }
            });
    }, [goToBottom, settleLinkTarget, startPositionRestore]);

    const showPositionTarget = React.useCallback((
        target: PositionTarget,
        node: HTMLElement,
        sessionKey: string,
        gate: TimelineRevealGate | null,
        releaseReveal: (() => void) | null,
    ): boolean => {
        if (target.kind === 'link') {
            linkServedRef.current = { key: sessionKey, serial: target.request.serial };
        }
        if (startPositionRestore(target, node, releaseReveal)) return true;
        showTargetFromOlderHistory(target, sessionKey, gate);
        return false;
    }, [showTargetFromOlderHistory, startPositionRestore]);

    const restoreSnapshot = React.useCallback(async (): Promise<boolean> => {
        const sessionKey = currentSessionKeyRef.current;
        if (!sessionKey) return false;
        if (restoredEntryKeyRef.current === sessionKey) return true;

        isAtEndRef.current = true;
        setUserOwnsScroll(false);
        modeRef.current = 'following-end';
        liveFollowGenerationRef.current = userGenerationRef.current;
        hideScrollButton();
        void listRef.current?.scrollToEnd({ animated: false });
        return false;
    }, [hideScrollButton]);

    const registerList = React.useCallback((list: TimelineListHandle | null, sessionKey?: string) => {
        if (sessionKey !== undefined) {
            if (list && sessionKey !== currentSessionKeyRef.current) return;
            if (!list && sessionKey !== listSessionKeyRef.current) return;
        }
        const previousNode = scrollRef.current;
        // SAFETY: the transcript list scrolls a div (MessageList).
        const node = (list?.getScrollableNode() as HTMLDivElement | null) ?? null;
        if (previousNode && previousNode !== node) {
            rememberOutgoingPosition(previousNode, listRef.current);
        }
        listRef.current = list;
        scrollRef.current = node;
        setScrollNode(node);
        listSessionKeyRef.current = node ? sessionKey ?? currentSessionKeyRef.current : null;
        if (previousNode && previousNode !== node) {
            retireScrollContent(previousNode, () => scrollRef.current === previousNode);
        }
    }, [rememberOutgoingPosition]);

    const applyIsAtEnd = React.useCallback((isAtEnd: boolean) => {
        if (!isAtEnd && isLiveFollowActive()) {
            hideScrollButton();
            return;
        }
        if (!isAtEnd && followGlideHeld()) return;
        if (!isAtEnd && pinnedThroughAnimationRef.current) return;
        if (isAtEndRef.current === isAtEnd) return;
        if (isAtEnd && isTurnRunning() && followStoppedAtGenerationRef.current === userGenerationRef.current) return;
        isAtEndRef.current = isAtEnd;
        setIsPinned(isAtEnd);
        if (isAtEnd) {
            modeRef.current = 'following-end';
            liveFollowGenerationRef.current = userGenerationRef.current;
            setUserOwnsScroll(false);
            hideScrollButton();
        } else {
            modeRef.current = 'free-scrolling';
            liveFollowGenerationRef.current = null;
            scheduleShowScrollButton();
        }
    }, [hideScrollButton, isLiveFollowActive, scheduleShowScrollButton]);

    const endArrivalPendingRef = React.useRef(false);
    const endArrivalFrameRef = React.useRef<number | null>(null);
    const endArrivalBandRef = React.useRef(0);
    const confirmEndArrived = React.useCallback((band: number) => {
        endArrivalBandRef.current = endArrivalPendingRef.current ? Math.max(endArrivalBandRef.current, band) : band;
        if (endArrivalPendingRef.current) return;
        endArrivalPendingRef.current = true;
        queueMicrotask(() => {
            if (!endArrivalPendingRef.current) return;
            endArrivalFrameRef.current = window.requestAnimationFrame(() => {
                endArrivalFrameRef.current = null;
                endArrivalPendingRef.current = false;
                if (isAtEndRef.current) return;
                const state = listRef.current?.getState();
                if (!state) return;
                if (state.contentLength - state.scroll - state.scrollLength <= endArrivalBandRef.current) applyIsAtEnd(true);
            });
        });
    }, [applyIsAtEnd]);
    const onIsAtEndChange = React.useCallback((isAtEnd: boolean) => {
        if (isAtEnd && userOwnsScrollRef.current && !isAtEndRef.current && !isTurnRunning()) {
            confirmEndArrived(TIMELINE_FOLLOW_REARM_THRESHOLD_PX);
            return;
        }
        applyIsAtEnd(isAtEnd);
    }, [applyIsAtEnd, confirmEndArrived]);

    const realContentOverflowsViewport = React.useCallback((list: TimelineListHandle): boolean => {
        const state = list.getState();
        if (state.data.length === 0) return false;

        const realContentBottom = getRowBottom(state, state.data.length - 1);
        if (realContentBottom === null) return false;
        const visibleScrollLength = Math.max(0, state.scrollLength - composerOverlayHeightRef.current);
        return realContentBottom > visibleScrollLength;
    }, []);

    const widthResizingRef = React.useRef(false);
    React.useEffect(() => {
        if (!scrollNode || !globalThis.ResizeObserver) return;
        let lastWidth: number | null = null;
        let quietTimer: ReturnType<typeof setTimeout> | null = null;
        const observer = new ResizeObserver((observerEntries) => {
            const width = observerEntries[observerEntries.length - 1]?.contentRect.width;
            if (width === undefined) return;
            if (lastWidth === null) {
                lastWidth = width;
                return;
            }
            if (Math.abs(width - lastWidth) < 1) return;
            lastWidth = width;
            widthResizingRef.current = true;
            if (quietTimer !== null) clearTimeout(quietTimer);
            quietTimer = setTimeout(() => {
                quietTimer = null;
                widthResizingRef.current = false;
                if (!isAtEndRef.current) return;
                if (userOwnsScrollRef.current || modeRef.current !== 'following-end') return;
                void listRef.current?.scrollToEnd({ animated: false });
            }, 350);
        });
        observer.observe(scrollNode);
        return () => {
            observer.disconnect();
            if (quietTimer !== null) clearTimeout(quietTimer);
            widthResizingRef.current = false;
        };
    }, [scrollNode]);

    const releaseFollowAtStop = React.useCallback((offerEnd = true) => {
        followStoppedAtGenerationRef.current = userGenerationRef.current;
        modeRef.current = 'free-scrolling';
        liveFollowGenerationRef.current = null;
        isAtEndRef.current = false;
        userOwnsScrollRef.current = true;
        setIsPinned(false);
        setUserOwnsScroll(true);
        listRef.current?.releaseEnd?.();
        if (offerEnd) scheduleShowScrollButton();
    }, [scheduleShowScrollButton]);
    releaseFollowAtStopRef.current = releaseFollowAtStop;
    const pageRevealFrameRef = React.useRef<number | null>(null);
    const revealWaitingPage = React.useCallback(() => {
        if (pageRevealRef.current === null || pageRevealFrameRef.current !== null) return;
        pageRevealFrameRef.current = window.requestAnimationFrame(() => {
            pageRevealFrameRef.current = null;
            const node = scrollRef.current;
            const reveal = pageRevealRef.current;
            if (!node || !reveal) return;
            if (reveal.generation !== userGenerationRef.current || performance.now() > reveal.until || !reveal.block.isConnected) {
                pageRevealRef.current = null;
                return;
            }
            const offset = node.scrollTop - node.getBoundingClientRect().top;
            const rect = reveal.block.getBoundingClientRect();
            const viewportLength = node.clientHeight;
            const scroll = node.scrollTop;
            const page = { top: rect.top + offset, bottom: rect.bottom + offset };
            const topGap = messageLinkOffsetTop(node);
            let target = resolvePageRevealTarget(page, scroll, viewportLength - listFooterSizeRef.current, topGap);
            if (target === null) return;
            const end = node.scrollHeight - viewportLength;
            if (end - target <= TIMELINE_FOLLOW_REARM_THRESHOLD_PX && page.top - topGap >= end) {
                target = end;
                resumeFollow();
            } else if (modeRef.current === 'following-end') {
                releaseFollowAtStop();
            }
            if (Math.abs(target - scroll) > viewportLength) {
                node.scrollTop = target + (target > scroll ? -viewportLength : viewportLength);
            }
            node.scrollTo({ top: target, behavior: followScrollBehavior() });
        });
    }, [releaseFollowAtStop, resumeFollow]);
    const revealWaitingPageRef = React.useRef(revealWaitingPage);
    revealWaitingPageRef.current = revealWaitingPage;
    React.useEffect(() => () => {
        if (pageRevealFrameRef.current !== null) window.cancelAnimationFrame(pageRevealFrameRef.current);
        pageRevealFrameRef.current = null;
        if (anchorTurnFrameRef.current !== null) window.cancelAnimationFrame(anchorTurnFrameRef.current);
        anchorTurnFrameRef.current = null;
        if (endArrivalFrameRef.current !== null) window.cancelAnimationFrame(endArrivalFrameRef.current);
        endArrivalFrameRef.current = null;
        endArrivalPendingRef.current = false;
    }, []);

    const offerEndIfLeftBehind = React.useCallback(() => {
        const list = listRef.current;
        if (!list || pinnedThroughAnimationRef.current) return;
        const state = list.getState();
        const below = state.contentLength - state.scroll - state.scrollLength;
        const hidden = lastRowBelowView(state, composerOverlayHeightRef.current);
        if (!isAtEndRef.current) {
            if (below <= 1) confirmEndArrived(1);
            else if (hidden) scheduleShowScrollButton();
            return;
        }
        const opened = rowExpandReleaseRef.current;
        if (opened && opened.generation === userGenerationRef.current) {
            if (below > 1) {
                opened.grew = true;
            } else if (opened.grew) {
                rowExpandReleaseRef.current = null;
                isAtEndRef.current = false;
                applyIsAtEnd(true);
                return;
            }
        }
        if (!isLive()) {
            if (!hidden) return;
            isAtEndRef.current = false;
            setIsPinned(false);
            scheduleShowScrollButton();
            return;
        }
        if (below <= 1 || performance.now() < sendUntilRef.current) return;
        releaseFollowAtStop(hidden);
    }, [applyIsAtEnd, confirmEndArrived, releaseFollowAtStop, scheduleShowScrollButton]);
    const reportedRowsRef = React.useRef<readonly unknown[] | undefined>(undefined);
    const onTimelineDataChange = React.useCallback((fromObserver?: boolean) => {
        reportedRowsRef.current = listRef.current?.rows?.();
        if (widthResizingRef.current) return;
        if (fromObserver === true) anchorTurn();
        else applyTurnAnchor();
        revealWaitingPage();
        offerEndIfLeftBehind();
    }, [anchorTurn, applyTurnAnchor, offerEndIfLeftBehind, revealWaitingPage]);

    const onTimelineDataChangeRef = React.useRef(onTimelineDataChange);
    onTimelineDataChangeRef.current = onTimelineDataChange;
    React.useEffect(() => {
        if (!scrollNode) return;
        const listen = listRef.current?.getState().listen;
        if (!listen) return;
        const unsubscribe = listen('totalSize', () => {
            onTimelineDataChangeRef.current(true);
        });
        return unsubscribe;
    }, [scrollNode]);

    const onManualNavigationRef = React.useRef(onManualNavigation);
    onManualNavigationRef.current = onManualNavigation;

    React.useEffect(() => {
        if (!scrollNode) return;

        const canScrollUp = () => {
            const list = listRef.current;
            if (!list) return false;
            if (list.getState().scroll > 1) return true;
            return realContentOverflowsViewport(list);
        };
        const gesture = () => {
            onManualNavigationRef.current();
        };
        const handleWheel = (event: WheelEvent) => {
            if (event.deltaY < 0 && !nestedScrollableConsumesWheelUp(scrollNode, event.target) && canScrollUp()) {
                gesture();
            }
        };
        let touchLastX: number | null = null;
        let touchLastY: number | null = null;
        const handleTouchStart = (event: TouchEvent) => {
            touchLastX = event.touches[0]?.clientX ?? null;
            touchLastY = event.touches[0]?.clientY ?? null;
        };
        const handleTouchMove = (event: TouchEvent) => {
            const x = event.touches[0]?.clientX ?? null;
            const y = event.touches[0]?.clientY ?? null;
            const lastX = touchLastX;
            const lastY = touchLastY;
            touchLastX = x;
            touchLastY = y;
            if (x === null || y === null || lastX === null || lastY === null) return;
            const dx = x - lastX;
            const dy = y - lastY;
            if (Math.abs(dy) <= Math.abs(dx)) return;
            const draggedUp = dy > 0;
            if ((draggedUp || !isAtEndRef.current) && canScrollUp()) gesture();
        };
        const handleTouchEnd = () => {
            touchLastX = null;
            touchLastY = null;
        };
        const handlePointerDown = (event: PointerEvent) => {
            if (isMiddleButtonPan(scrollNode, event)) {
                if (canScrollUp()) gesture();
                return;
            }
            if ((event.target === scrollNode || !isAtEndRef.current) && canScrollUp()) gesture();
        };
        const handleKeyDown = (event: KeyboardEvent) => {
            if (isFollowReleaseKey(event) && canScrollUp()) gesture();
        };
        const stopFrameScroll = onFrameScroll(scrollNode, (direction) => {
            if ((direction === 'up' || !isAtEndRef.current) && canScrollUp()) gesture();
        });
        const stopRowExpand = onRowExpand(scrollNode, () => {
            if (modeRef.current !== 'following-end') return;
            gesture();
            rowExpandReleaseRef.current = { generation: userGenerationRef.current, grew: false };
            void listRef.current?.scrollToOffset({ offset: scrollNode.scrollTop, animated: false });
        });
        const stopPageWaiting = onPageWaiting(scrollNode, (block, pageId) => {
            const reveal = pageRevealRef.current;
            if (reveal?.pageId === pageId) {
                reveal.block = block;
            } else {
                if (revealedPagesRef.current.has(pageId)) return;
                revealedPagesRef.current.add(pageId);
                const following = modeRef.current === 'following-end' && isLiveFollowActive();
                const stopped = followStoppedAtGenerationRef.current === userGenerationRef.current;
                if (!following && !stopped) return;
                pageRevealRef.current = { pageId, block, generation: userGenerationRef.current, until: performance.now() + PAGE_REVEAL_SETTLE_MS };
            }
            revealWaitingPageRef.current();
        });
        const stopTabStep = onTabStep(scrollNode, (block) => {
            void listRef.current?.scrollToOffset({ offset: scrollNode.scrollTop, animated: false });
            pageRevealRef.current = { pageId: null, block, generation: userGenerationRef.current, until: performance.now() + PAGE_REVEAL_SETTLE_MS };
            revealWaitingPageRef.current();
        });
        const handleScroll = () => {
            const scrollTop = scrollNode.scrollTop;
            const viewportLength = listRef.current?.getState().scrollLength ?? 0;
            setNearContentStart(scrollTop < viewportLength * LOAD_OLDER_REACH_VIEWPORTS);
            if (sessionIsWorkingRef.current) anchorTurnRef.current();
        };

        scrollNode.addEventListener('wheel', handleWheel, { passive: true });
        scrollNode.addEventListener('touchstart', handleTouchStart, { passive: true });
        scrollNode.addEventListener('touchmove', handleTouchMove, { passive: true });
        scrollNode.addEventListener('touchend', handleTouchEnd, { passive: true });
        scrollNode.addEventListener('touchcancel', handleTouchEnd, { passive: true });
        scrollNode.addEventListener('pointerdown', handlePointerDown, { passive: true });
        scrollNode.addEventListener('keydown', handleKeyDown);
        scrollNode.addEventListener('scroll', handleScroll, { passive: true });

        return () => {
            scrollNode.removeEventListener('wheel', handleWheel);
            scrollNode.removeEventListener('touchstart', handleTouchStart);
            scrollNode.removeEventListener('touchmove', handleTouchMove);
            scrollNode.removeEventListener('touchend', handleTouchEnd);
            scrollNode.removeEventListener('touchcancel', handleTouchEnd);
            scrollNode.removeEventListener('pointerdown', handlePointerDown);
            scrollNode.removeEventListener('keydown', handleKeyDown);
            scrollNode.removeEventListener('scroll', handleScroll);
            stopFrameScroll();
            stopRowExpand();
            stopPageWaiting();
            stopTabStep();
            pageRevealRef.current = null;
        };
    }, [isLiveFollowActive, realContentOverflowsViewport, scrollNode]);

    const lastSessionKeyRef = React.useRef<string | null>(null);
    React.useLayoutEffect(() => {
        if (!currentSessionId || !currentSessionKey || currentSessionKey === lastSessionKeyRef.current) {
            return;
        }
        lastSessionKeyRef.current = currentSessionKey;
        MessageFreshnessDetector.getInstance().recordSessionStart(currentSessionId);
        restoreRef.current?.cancel();
        restoredEntryKeyRef.current = null;
        releaseMessageFocusOutside(currentSessionId, pinned);
        if (!pinned) releaseWaitingPageRevealOutside(currentSessionId);
        linkServedRef.current = null;
        isAtEndRef.current = true;
        setUserOwnsScroll(false);
        setNearContentStart(true);
        modeRef.current = 'following-end';
        liveFollowGenerationRef.current = userGenerationRef.current;
        followStoppedAtGenerationRef.current = null;
        hideScrollButton();
    }, [currentSessionId, currentSessionKey, hideScrollButton, pinned]);

    React.useLayoutEffect(() => {
        if (!currentSessionKey || !scrollNode) return;
        const releaseReveal = revealGate?.hold() ?? null;
        const rebuilt = handledEntryRef.current?.key === currentSessionKey && handledEntryRef.current.node.deref() !== scrollNode;
        if (scrollRef.current === scrollNode && (handledEntryRef.current?.key !== currentSessionKey || rebuilt)) {
            handledEntryRef.current = { key: currentSessionKey, node: new WeakRef(scrollNode) };
            turnAnchorMemory.restore(currentSessionKey, currentSessionIdRef.current, scrollNode);
            const linkRequest = peekMessageFocus(currentSessionIdRef.current, pinned);
            if (linkRequest?.messageId === null) focusEnd();
            const pageRequested = !pinned && isWaitingPageRevealPending(currentSessionIdRef.current);
            const remembered = pageRequested ? null : readSessionScrollPosition(currentSessionKey);
            const heldTop = linkRequest || pageRequested || remembered ? null : takeHeldAnchor(scrollNode);
            const target: PositionTarget | null = linkRequest
                ? messageFocusTarget(linkRequest, scrollNode)
                : remembered ? { kind: 'remembered', anchor: remembered } : null;
            if (target && showPositionTarget(target, scrollNode, currentSessionKey, revealGate, releaseReveal)) {
                restoredEntryKeyRef.current = currentSessionKey;
                return () => releaseReveal?.();
            }
            const end = scrollNode.scrollHeight - scrollNode.clientHeight;
            if (heldTop !== null && end - heldTop > 1) {
                scrollNode.scrollTop = Math.max(0, heldTop);
                restoredEntryKeyRef.current = currentSessionKey; releaseFollowAtStopRef.current();
            } else if (rebuilt && !target) scrollNode.scrollTop = end;
        }
        let frame: number | null = null;
        const settle = () => {
            frame = null;
            if (!userOwnsScrollRef.current && modeRef.current === 'following-end') {
                const end = scrollNode.scrollHeight - scrollNode.clientHeight;
                if (end - scrollNode.scrollTop > 1) scrollNode.scrollTop = end;
            }
            releaseReveal?.();
        };
        frame = requestAnimationFrame(settle);
        return () => {
            if (frame !== null) cancelAnimationFrame(frame);
            releaseReveal?.();
        };
    }, [currentSessionKey, focusEnd, pinned, revealGate, scrollNode, showPositionTarget, turnAnchorMemory]);

    React.useEffect(() => {
        if (!scrollNode || !currentSessionKey) return;
        const showRequested = () => {
            if (scrollRef.current !== scrollNode || handledEntryRef.current?.key !== currentSessionKey) return;
            const request = peekMessageFocus(currentSessionIdRef.current, pinned);
            if (!request) return;
            const served = linkServedRef.current;
            if (served?.key === currentSessionKey && served.serial === request.serial) return;
            const target = messageFocusTarget(request, scrollNode);
            if (target) showPositionTarget(target, scrollNode, currentSessionKey, null, null);
            else focusEnd();
        };
        showRequested();
        return subscribeMessageFocus(showRequested);
    }, [currentSessionKey, focusEnd, pinned, scrollNode, showPositionTarget]);

    React.useEffect(() => {
        if (pinned || !scrollNode || !currentSessionKey) return;
        const showRequested = () => {
            if (scrollRef.current !== scrollNode || handledEntryRef.current?.key !== currentSessionKey) return;
            const pageId = pendingWaitingPageID();
            if (!takeWaitingPageReveal(currentSessionIdRef.current)) return;
            restoreRef.current?.cancel();
            jumpToEnd('instant');
            revealedPagesRef.current.clear();
            const block = findWaitingPage(scrollNode, pageId);
            if (pageId === null || !block) {
                dispatchPageWaiting(block);
                return;
            }
            revealedPagesRef.current.add(pageId);
            pageRevealRef.current = { pageId, block, generation: userGenerationRef.current, until: performance.now() + PAGE_REVEAL_SETTLE_MS };
            revealWaitingPageRef.current();
        };
        showRequested();
        return subscribeRequestReveal(showRequested);
    }, [currentSessionKey, jumpToEnd, pinned, scrollNode]);

    React.useEffect(() => {
        if (!scrollNode) return;
        const glide = createKeyboardFollowGlide({
            scrollNode,
            canFollow: () => !userOwnsScrollRef.current && isAtEndRef.current && modeRef.current === 'following-end',
        });
        followGlideRef.current = glide;
        return () => {
            glide.dispose();
            if (followGlideRef.current === glide) followGlideRef.current = null;
        };
    }, [scrollNode]);

    React.useEffect(() => {
        if (!scrollNode || !globalThis.MutationObserver) return;
        const content = scrollNode.firstElementChild;
        if (!content) return;
        const pin = () => {
            if (userOwnsScrollRef.current || !isAtEndRef.current || modeRef.current !== 'following-end') return;
            if (followGlideHeld()) return;
            if (widthResizingRef.current || isLayoutAnimating()) {
                const measured = scrollNode.scrollHeight - scrollNode.clientHeight;
                const offset = measured + (pinnedThroughAnimationRef.current ? animationEndCorrectionRef.current : 0);
                if (Math.abs(offset - scrollNode.scrollTop) > 1) {
                    scrollNode.scrollTop = offset;
                }
                return;
            }
            if (isLive()) return;
            if (listRef.current?.rows?.() !== reportedRowsRef.current) offerEndIfLeftBehind();
            if (isAtEndRef.current) pinEndAtRest(scrollNode);
        };
        const grew = () => {
            anchorTurn();
            pin();
        };
        let cancelMutationFrame: (() => void) | null = null;
        const mutations = new MutationObserver(() => {
            if (pendingSendRef.current) applyTurnAnchor();
            cancelMutationFrame ??= onNextFrame(() => { cancelMutationFrame = null; grew(); });
        });
        mutations.observe(content, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] });
        const resizes = globalThis.ResizeObserver ? new ResizeObserver(grew) : null;
        resizes?.observe(content);
        resizes?.observe(scrollNode);
        return () => {
            cancelMutationFrame?.();
            mutations.disconnect();
            resizes?.disconnect();
        };
    }, [anchorTurn, applyTurnAnchor, offerEndIfLeftBehind, scrollNode]);

    React.useEffect(() => {
        if (!scrollNode) return;
        let startGeneration = 0;
        const settle = () => {
            if (!pinnedThroughAnimationRef.current) return;
            pinnedThroughAnimationRef.current = false;
            if (userGenerationRef.current !== startGeneration || userOwnsScrollRef.current) return;
            isAtEndRef.current = true;
            modeRef.current = 'following-end';
            const end = scrollNode.scrollHeight - scrollNode.clientHeight + animationEndCorrectionRef.current;
            if (Math.abs(end - scrollNode.scrollTop) > 1) scrollNode.scrollTop = end;
        };
        const release = onLayoutAnimationStart(() => {
            if (userOwnsScrollRef.current || !isAtEndRef.current || modeRef.current !== 'following-end') return;
            const correction = scrollNode.scrollTop - (scrollNode.scrollHeight - scrollNode.clientHeight);
            animationEndCorrectionRef.current = Math.abs(correction) <= ANIMATION_END_CORRECTION_MAX_PX ? correction : 0;
            pinnedThroughAnimationRef.current = true;
            startGeneration = userGenerationRef.current;
            runWhenLayoutSettled(settle);
        });
        return () => {
            release();
            cancelWhenLayoutSettled(settle);
            pinnedThroughAnimationRef.current = false;
        };
    }, [scrollNode]);

    React.useEffect(() => {
        if (!scrollNode) return;
        const settle = () => scrollNode.removeAttribute('data-columns-moving');
        const release = onWidthDragStart(() => {
            scrollNode.setAttribute('data-columns-moving', '');
            runWhenLayoutSettled(settle);
        });
        return () => {
            release();
            cancelWhenLayoutSettled(settle);
            settle();
        };
    }, [scrollNode]);

    React.useEffect(() => {
        setIsFollowingProgrammatically(!showScrollButton && !userOwnsScroll);
    }, [showScrollButton, userOwnsScroll]);

    React.useEffect(() => () => {
        cancelShowButtonTimer();
        clearGoToBottomReasserts();
        restoreRef.current?.cancel();
    }, [cancelShowButtonTimer, clearGoToBottomReasserts]);

    useActiveTurnSpy(scrollNode, onActiveTurnChange);

    return {
        scrollRef,
        scrollNode,
        isPinned,
        registerList,
        captureOutgoingPosition,
        onIsAtEndChange,
        onListMetricsChange,
        onManualNavigation,
        takeViewport,
        onTimelineDataChange,
        showScrollButton,
        userOwnsScroll,
        nearContentStart,
        isFollowingProgrammatically,
        goToBottom,
        scrollToBottomOnSend,
        restoreSnapshot,
    };
};

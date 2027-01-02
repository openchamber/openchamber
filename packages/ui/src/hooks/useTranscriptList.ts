import { connectCodeActionBlur } from '@/components/chat/engine/native/markdown/codeActionBlur';
import React from 'react';

import type { TimelineListHandle } from '@/hooks/useChatTimelineScroll';
import { useTranscriptSelectionHold } from '@/hooks/useTranscriptSelectionHold';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { useUIStore } from '@/stores/useUIStore';
import type { TimelineRow } from '@/components/chat/lib/turns/timelineRows';
import type { ListMetrics } from '@/components/chat/timeline/types';
import type { TimelineRowContextValue } from '@/components/chat/timeline/timelineRowContext';
import { isTouchLayout } from '@/components/chat/timeline/timelineMetrics';
import { useStableEvent } from '@/components/chat/timeline/useStableEvent';
import { buildInView } from '@/components/chat/engine/buildInView';
import { TranscriptList } from '@/components/chat/engine/transcriptList';
import type { RowsMotionIntent } from '@/components/chat/engine/rowMotion';
import type { Island, IslandHub } from '@/components/chat/engine/native/islandHub';
import { NativeRowRenderer } from '@/components/chat/engine/native/nativeRowRenderer';
import type { NativeContext } from '@/components/chat/engine/native/types';
import { onNextFrame } from '@/lib/timing/onNextFrame';

type TranscriptListInput = {
    sessionKey: string;
    rows: readonly TimelineRow[];
    stickyRowIndices: readonly number[] | undefined;
    endPinningReleased: boolean;
    showReasoningTraces: boolean;
    collapsibleThinkingBlocks: boolean;
    registerList?: (list: TimelineListHandle | null) => void;
    onIsAtEndChange?: (isAtEnd: boolean) => void;
    onListMetricsChange?: (metrics: ListMetrics) => void;
    onTimelineDataChange?: () => void;
    listRef: React.RefObject<TimelineListHandle | null>;
    motionRef: React.RefObject<((intent: RowsMotionIntent) => void) | null>;
    hub: IslandHub;
    rowContext: TimelineRowContextValue;
    nativeContext: NativeContext;
};

type TranscriptListBinding = {
    setScroller: (node: HTMLDivElement | null) => void;
    setHeader: (node: HTMLDivElement | null) => void;
    setList: (node: HTMLDivElement | null) => void;
    setFooter: (node: HTMLDivElement | null) => void;
    scroller: HTMLDivElement | null;
    takeHiddenRows: () => boolean;
};

export const useTranscriptList = ({
    sessionKey,
    rows,
    stickyRowIndices,
    endPinningReleased,
    showReasoningTraces,
    collapsibleThinkingBlocks,
    registerList,
    onIsAtEndChange,
    onListMetricsChange,
    onTimelineDataChange,
    listRef,
    motionRef,
    hub,
    rowContext,
    nativeContext,
}: TranscriptListInput): TranscriptListBinding => {
    const [scroller, setScroller] = React.useState<HTMLDivElement | null>(null);
    const [header, setHeader] = React.useState<HTMLDivElement | null>(null);
    const [list, setList] = React.useState<HTMLDivElement | null>(null);
    const [footer, setFooter] = React.useState<HTMLDivElement | null>(null);
    const engineRef = React.useRef<TranscriptList | null>(null);
    const rendererRef = React.useRef<NativeRowRenderer | null>(null);
    const environmentRef = React.useRef({ rowContext, nativeContext });
    environmentRef.current = { rowContext, nativeContext };

    React.useLayoutEffect(() => {
        rendererRef.current?.setEnvironment(rowContext, nativeContext);
    }, [nativeContext, rowContext]);

    const endPinningReleasedRef = React.useRef(endPinningReleased);
    endPinningReleasedRef.current = endPinningReleased;
    const releasedAheadRef = React.useRef(false);
    React.useLayoutEffect(() => {
        releasedAheadRef.current = false;
    }, [endPinningReleased]);
    const collapsibleUserMessages = useUIStore((state) => state.collapsibleUserMessages);
    const sizeMetricsRef = React.useRef({ showReasoningTraces, collapsibleThinkingBlocks, collapsibleUserMessages });
    sizeMetricsRef.current = { showReasoningTraces, collapsibleThinkingBlocks, collapsibleUserMessages };
    const reportAtEnd = useStableEvent((isAtEnd: boolean) => onIsAtEndChange?.(isAtEnd));
    const reportMetrics = useStableEvent((metrics: ListMetrics) => onListMetricsChange?.(metrics));
    const reportData = useStableEvent(() => onTimelineDataChange?.());

    React.useLayoutEffect(() => {
        engineRef.current?.setRows(rows, stickyRowIndices);
    }, [rows, stickyRowIndices]);

    React.useEffect(() => {
        if (!engineRef.current) return;
        return onNextFrame(reportData);
    }, [reportData, rows]);

    const rowsRef = React.useRef({ rows, stickyRowIndices });
    rowsRef.current = { rows, stickyRowIndices };
    const connectedRef = React.useRef(false);
    const mounted = React.useRef(false);
    React.useInsertionEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
            queueMicrotask(() => {
                if (mounted.current) return;
                engineRef.current?.dispose();
                rendererRef.current?.dispose();
            });
        };
    }, []);
    React.useLayoutEffect(() => {
        if (!scroller || !header || !list || !footer) return;
        let engine = engineRef.current;
        const created = !engine;
        if (!engine) {
            const totalSizeListeners = new Set<(value: number) => void>();
            engine = new TranscriptList({
                scroller,
                list,
                header,
                footer,
                memoryScope: `${getRuntimeKey()}\u0000${sessionKey}`,
                renderer: rendererRef.current ??= new NativeRowRenderer(hub, environmentRef.current.rowContext, environmentRef.current.nativeContext),
                sizeAnchoring: () => endPinningReleasedRef.current || releasedAheadRef.current,
                onTotalSize: () => { for (const listener of totalSizeListeners) listener(0); },
                onIsAtEndChange: reportAtEnd,
                onMetricsChange: reportMetrics,
                sizeMetrics: () => sizeMetricsRef.current,
                touchLayout: isTouchLayout,
            });
            engineRef.current = engine;
            const built = engine;
            motionRef.current = (intent) => built.intendMotion(intent);
            listRef.current = {
                getState: () => built.getState(),
                listenTotalSize: (callback) => { totalSizeListeners.add(callback); return () => { totalSizeListeners.delete(callback); }; },
                getScrollableNode: () => scroller,
                rows: () => rowsRef.current.rows,
                resumeEnd: () => {
                    releasedAheadRef.current = false;
                },
                releaseEnd: () => {
                    if (endPinningReleasedRef.current || releasedAheadRef.current) return;
                    releasedAheadRef.current = true;
                    built.takeAnchor();
                },
                keepPlace: () => {
                    built.anchorNode(null);
                    built.reportAtEnd();
                },
                anchorNode: (node) => built.anchorNode(node),
                buildInView: () => buildInView({
                    getState: () => built.getState(),
                    ensureBuilt: (index) => built.ensureBuilt(index),
                    isBuilt: (index) => built.nodeForKey(built.rows[index]?.key ?? '')?.parentElement?.hasAttribute('data-row-built') === true,
                }, built.readMetrics().headerSize),
                scrollToEnd: (options) => built.scrollToEnd(options?.animated === true),
                scrollToOffset: ({ offset, animated }) => built.scrollToOffset(offset, animated === true),
                scrollToIndex: ({ index, animated, viewPosition, viewOffset }) => built.scrollToIndex(index, { animated, viewPosition, viewOffset }),
            };
            engine.setRows(rowsRef.current.rows, rowsRef.current.stickyRowIndices);
        }
        const renderer = rendererRef.current;
        renderer?.setSuspended(false);
        engine.connect();
        connectedRef.current = true;
        const disconnectBlur = connectCodeActionBlur(scroller);
        const connected = engine;
        const settleAnchor = () => connected.settleAnchor();
        scroller.addEventListener('pointerdown', settleAnchor, { capture: true, passive: true });
        hub.setRowHolder((anchor) => {
            const key = connected.rowKeyOfNode(anchor);
            return key === null ? () => {} : connected.hold([key]);
        });
        registerList?.(listRef.current);
        if (created) reportData();
        return () => {
            scroller.removeEventListener('pointerdown', settleAnchor, { capture: true });
            disconnectBlur();
            hub.setRowHolder(null);
            renderer?.setSuspended(true);
            engine.disconnect();
            connectedRef.current = false;
            registerList?.(null);
        };
    }, [footer, header, hub, list, listRef, registerList, reportAtEnd, reportData, reportMetrics, scroller, sessionKey]);

    useTranscriptSelectionHold(engineRef, scroller);

    const takeHiddenRows = React.useCallback((): boolean => {
        if (!engineRef.current || connectedRef.current) return false;
        rendererRef.current?.setEnvironment(environmentRef.current.rowContext, environmentRef.current.nativeContext);
        engineRef.current.setRows(rowsRef.current.rows, rowsRef.current.stickyRowIndices);
        return true;
    }, []);

    return { setScroller, setHeader, setList, setFooter, scroller, takeHiddenRows };
};

export const useIslandCommit = (islands: readonly Island[], onCommit?: () => void): void => {
    React.useLayoutEffect(() => {
        onCommit?.();
    }, [islands, onCommit]);
};

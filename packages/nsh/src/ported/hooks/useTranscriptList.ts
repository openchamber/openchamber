import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Bounds, ListProps, ListRef, ScrollEvent } from "nsh";

import type { TimelineListHandle } from "@/hooks/useChatTimelineScroll";
import type { TimelineRow } from "@/components/chat/lib/turns/timelineRows";
import type { ListMetrics } from "@/components/chat/timeline/types";

import { getRuntimeKey } from "../../state/runtime-switch";

const END_THRESHOLD = 40;

type RowGeometry = {
  positionAtIndex?: (index: number) => number | undefined;
  sizeAtIndex?: (index: number) => number | undefined;
};

export type NativeTimelineListHandle = Omit<TimelineListHandle, "getScrollableNode" | "rows"> & {
  getScrollableNode: () => ListRef;
  rows: () => readonly TimelineRow[];
};

type TranscriptListInput = {
  sessionKey: string;
  rows: readonly TimelineRow[];
  stickyRowIndices: readonly number[] | undefined;
  endPinningReleased: boolean;
  registerList?: (list: NativeTimelineListHandle | null, sessionKey?: string) => void;
  onIsAtEndChange?: (isAtEnd: boolean) => void;
  onListMetricsChange?: (metrics: ListMetrics) => void;
  onTimelineDataChange?: () => void;
  listRef: { current: NativeTimelineListHandle | null };
  rowGeometry?: RowGeometry;
};

type ListObservation = {
  scroll: number;
  scrollLength: number;
  contentLength: number;
  atEnd: boolean | undefined;
  metrics: ListMetrics;
  totalSizeListeners: Set<(size: number) => void>;
};

type TranscriptListBinding = {
  setScroller: (node: ListRef | null) => void;
  setList: (node: ListRef | null) => void;
  scroller: ListRef | null;
  onHeaderLayout: (event: { bounds: Bounds }) => void;
  onFooterLayout: (event: { bounds: Bounds }) => void;
  listProps: Pick<ListProps<TimelineRow>, "each" | "keyExtractor" | "stickyHeaderIndices" | "maintainVisibleContentPosition" | "onScroll">;
};

export function useTranscriptList(input: TranscriptListInput): TranscriptListBinding {
  const { sessionKey, rows, stickyRowIndices, endPinningReleased, listRef, registerList } = input;
  const runtimeKey = getRuntimeKey();
  const [scroller, setScroller] = useState<ListRef | null>(null);
  const [releasedAhead, setReleasedAhead] = useState(false);
  const current = useRef(input);
  current.current = input;
  const observation = useMemo((): ListObservation => ({
    scroll: 0,
    scrollLength: 0,
    contentLength: 0,
    atEnd: undefined,
    metrics: { headerSize: 0, footerSize: 0 },
    totalSizeListeners: new Set(),
  }), [runtimeKey, sessionKey, scroller]);

  useLayoutEffect(() => {
    setReleasedAhead(false);
  }, [runtimeKey, sessionKey, endPinningReleased]);

  useLayoutEffect(() => {
    if (!scroller) return;
    const geometry = () => current.current.rowGeometry;
    const handle: NativeTimelineListHandle = {
      getState: () => ({
        data: current.current.rows,
        scroll: observation.scroll,
        scrollLength: observation.scrollLength,
        contentLength: observation.contentLength,
        positionAtIndex: (index) => geometry()?.positionAtIndex?.(index),
        sizeAtIndex: (index) => geometry()?.sizeAtIndex?.(index),
        listen: (_type, listener) => {
          observation.totalSizeListeners.add(listener);
          return () => { observation.totalSizeListeners.delete(listener); };
        },
      }),
      getScrollableNode: () => scroller,
      rows: () => current.current.rows,
      releaseEnd: () => setReleasedAhead(true),
      resumeEnd: () => setReleasedAhead(false),
      scrollToEnd: (options) => scroller.scrollToEnd(options),
      scrollToOffset: ({ offset, animated }) => scroller.scrollTo({ y: offset, animated }),
      scrollToIndex: (target) => scroller.scrollToIndex(target),
    };
    listRef.current = handle;
    registerList?.(handle, sessionKey);
    return () => {
      observation.totalSizeListeners.clear();
      if (listRef.current === handle) listRef.current = null;
      registerList?.(null, sessionKey);
    };
  }, [scroller, observation, listRef, registerList, sessionKey]);

  useEffect(() => {
    if (!scroller) return;
    const frame = requestAnimationFrame(() => current.current.onTimelineDataChange?.());
    return () => cancelAnimationFrame(frame);
  }, [scroller, observation, rows, stickyRowIndices]);

  const onScroll = ({ offset, size, contentSize }: ScrollEvent) => {
    const previousLength = observation.contentLength;
    observation.scroll = offset.y;
    observation.scrollLength = size.height;
    observation.contentLength = contentSize.height;
    const atEnd = observation.contentLength - observation.scroll - observation.scrollLength <= END_THRESHOLD;
    if (previousLength !== observation.contentLength) {
      for (const listener of observation.totalSizeListeners) listener(observation.contentLength);
    }
    if (observation.atEnd !== atEnd) {
      observation.atEnd = atEnd;
      current.current.onIsAtEndChange?.(atEnd);
    }
  };
  const measure = (key: keyof ListMetrics, bounds: Bounds) => {
    if (observation.metrics[key] === bounds.size.height) return;
    observation.metrics = { ...observation.metrics, [key]: bounds.size.height };
    current.current.onListMetricsChange?.(observation.metrics);
  };

  return {
    setScroller,
    setList: setScroller,
    scroller,
    onHeaderLayout: ({ bounds }) => measure("headerSize", bounds),
    onFooterLayout: ({ bounds }) => measure("footerSize", bounds),
    listProps: {
      each: rows,
      keyExtractor: (row) => row.key,
      stickyHeaderIndices: stickyRowIndices ? [...stickyRowIndices] : undefined,
      maintainVisibleContentPosition: endPinningReleased || releasedAhead ? {} : {
        autoscrollToBottomThreshold: END_THRESHOLD,
      },
      onScroll,
    },
  };
}

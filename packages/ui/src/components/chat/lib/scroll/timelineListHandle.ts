import type { TimelineListMeasurementState } from './timelineScrollAnchoring';

export interface TimelineListHandle {
    getState: () => TimelineListMeasurementState & {
        readonly scroll: number;
        readonly contentLength: number;
        readonly listen?: (listenerType: 'totalSize', callback: (value: number) => void) => () => void;
    };
    readonly listenTotalSize?: (callback: (value: number) => void) => () => void;
    getScrollableNode: () => HTMLElement | null;
    readonly rows?: () => readonly unknown[];
    readonly releaseEnd?: () => void;
    readonly resumeEnd?: () => void;
    readonly keepPlace?: () => void;
    readonly anchorNode?: (node: Node) => void;
    readonly buildInView?: () => boolean;
    scrollToEnd: (options?: { animated?: boolean }) => unknown;
    scrollToOffset: (params: { offset: number; animated?: boolean }) => unknown;
    scrollToIndex: (params: {
        index: number;
        animated?: boolean;
        viewPosition?: number;
        viewOffset?: number;
    }) => unknown;
}

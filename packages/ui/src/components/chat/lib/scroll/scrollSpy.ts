import { cancelWhenLayoutSettled, isLayoutAnimating, runWhenLayoutSettled } from '@/lib/layoutAnimation';
import { runNextTask } from '@/lib/timing/runNextTask';

type ScrollSpyInput = {
    onActive: (id: string) => void;
    raf?: (cb: FrameRequestCallback) => number;
    caf?: (id: number) => void;
    afterFrame?: (run: () => void) => void;
    ResizeObserver?: typeof globalThis.ResizeObserver;
    MutationObserver?: typeof globalThis.MutationObserver;
};

const READ_LINE_VIEWPORT_FACTOR = 0.5;

const BOTTOM_ANCHOR_MIN_PX = 48;
const BOTTOM_ANCHOR_VIEWPORT_FACTOR = 0.1;

const isInBottomAnchorZone = (container: HTMLDivElement): boolean => {
    const distanceFromBottom = container.scrollHeight - container.scrollTop - container.clientHeight;
    return distanceFromBottom <= Math.max(BOTTOM_ANCHOR_MIN_PX, container.clientHeight * BOTTOM_ANCHOR_VIEWPORT_FACTOR);
};

const DOCUMENT_POSITION_FOLLOWING = 4;

const byDocumentOrder = (a: HTMLElement, b: HTMLElement): number => (
    a.compareDocumentPosition(b) & DOCUMENT_POSITION_FOLLOWING ? -1 : 1
);

const pickTurnAt = (ordered: readonly HTMLElement[], cutoff: number): number => {
    let lo = 0;
    let hi = ordered.length - 1;
    let out = 0;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (ordered[mid].getBoundingClientRect().top <= cutoff) {
            out = mid;
            lo = mid + 1;
        } else {
            hi = mid - 1;
        }
    }
    return out;
};

export const createScrollSpy = (input: ScrollSpyInput) => {
    const raf = input.raf ?? requestAnimationFrame;
    const caf = input.caf ?? cancelAnimationFrame;
    const afterFrame = input.afterFrame ?? runNextTask;
    const CtorRO = input.ResizeObserver ?? globalThis.ResizeObserver;
    const CtorMO = input.MutationObserver ?? globalThis.MutationObserver;

    let root: HTMLDivElement | undefined;
    let ro: ResizeObserver | undefined;
    let mo: MutationObserver | undefined;
    let frame: number | undefined;
    let active: string | undefined;
    let dirty = true;

    const nodes = new Map<HTMLElement, string>();
    let ordered: HTMLElement[] = [];

    const schedule = () => {
        if (frame !== undefined) {
            return;
        }
        if (isLayoutAnimating()) {
            runWhenLayoutSettled(schedule);
            return;
        }
        frame = raf(() => {
            const mine = frame;
            afterFrame(() => {
                if (frame !== mine) return;
                frame = undefined;
                update();
            });
        });
    };

    const update = () => {
        const container = root;
        if (!container) {
            return;
        }
        if (dirty) {
            ordered = [...nodes.keys()].sort(byDocumentOrder);
            dirty = false;
        }
        if (ordered.length === 0) {
            return;
        }

        const index = isInBottomAnchorZone(container)
            ? ordered.length - 1
            : pickTurnAt(ordered, container.getBoundingClientRect().top + container.clientHeight * READ_LINE_VIEWPORT_FACTOR);
        const next = nodes.get(ordered[index]);
        if (!next || next === active) {
            return;
        }

        active = next;
        input.onActive(next);
    };

    const observe = () => {
        const container = root;
        if (!container) {
            return;
        }

        ro?.disconnect();
        ro = undefined;
        if (CtorRO) {
            const observer = new CtorRO(schedule);
            observer.observe(container);
            ro = observer;
        }

        mo?.disconnect();
        mo = undefined;
        if (CtorMO) {
            const observer = new CtorMO(schedule);
            observer.observe(container, { subtree: true, childList: true });
            mo = observer;
        }

        dirty = true;
        schedule();
    };

    const setContainer = (element?: HTMLDivElement) => {
        if (root === element) {
            return;
        }

        root = element;
        active = undefined;
        observe();
    };

    const register = (element: HTMLElement, id: string) => {
        nodes.set(element, id);
        dirty = true;
        schedule();
    };

    const unregister = (element: HTMLElement) => {
        if (!nodes.has(element)) {
            return;
        }

        nodes.delete(element);
        dirty = true;
        schedule();
    };

    const markDirty = () => {
        dirty = true;
        schedule();
    };

    const clear = () => {
        nodes.clear();
        ordered = [];
        active = undefined;
        dirty = true;
    };

    const destroy = () => {
        if (frame !== undefined) {
            caf(frame);
        }
        frame = undefined;
        cancelWhenLayoutSettled(schedule);
        clear();
        ro?.disconnect();
        mo?.disconnect();
        ro = undefined;
        mo = undefined;
        root = undefined;
    };

    return {
        setContainer,
        register,
        unregister,
        onScroll: schedule,
        markDirty,
        clear,
        destroy,
        getActiveId: () => active,
    };
};

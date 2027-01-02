import { afterDelay } from '@/lib/timing/afterDelay';
import { onNextFrame } from '@/lib/timing/onNextFrame';
import { isScrollToEndKey, onCardRoomChange } from './timelineScrollIntent';
import { TIMELINE_FOLLOW_REARM_THRESHOLD_PX } from './timelineScrollAnchoring';

const REST_MS = 150;
const SLACK_PX = 10;

interface CardRoomHoldOptions {
    readonly node: HTMLElement;
    readonly getState: () => { readonly scroll: number; readonly scrollLength: number; readonly contentLength: number } | undefined;
    readonly isReader: () => boolean;
    readonly isNearEnd: () => boolean;
    readonly onLeftEnd: () => void;
    readonly onReachedEnd: () => void;
    readonly onGap: () => void;
    readonly goToEnd: () => void;
    readonly keepPlace: () => void;
}

export type CardRoomHold = ReturnType<typeof createCardRoomHold>;

interface Place {
    readonly scroll: number;
    readonly length: number;
    readonly below: number;
}

const contentOf = (node: HTMLElement): HTMLElement | null => (
    node.firstElementChild instanceof HTMLElement ? node.firstElementChild : null
);

export const standsInCardGap = (node: HTMLElement): boolean => Boolean(contentOf(node)?.style.paddingBottom);

export const createCardRoomHold = (options: CardRoomHoldOptions) => {
    const { node, getState, isReader, isNearEnd } = options;
    const content = contentOf(node);
    let held = 0;
    let card: 'open' | 'closed' | null = null;
    let climbed = 0;
    let wentToEnd = true;
    let offersEnd = false;
    let settled: Place | null = null;
    let cancelRest: (() => void) | null = null;
    let cancelKey: (() => void) | null = null;

    const hold = (px: number) => {
        if (px === held || !content) return;
        held = px;
        content.style.paddingBottom = px > 0 ? `${px}px` : '';
    };
    const measure = (): Place | null => {
        const state = getState();
        if (!state || state.scrollLength <= 0) return null;
        const length = state.contentLength - held;
        const below = length - state.scrollLength - state.scroll;
        return { scroll: state.scroll, length, below: state.scroll > 0 ? below : Math.max(0, below) };
    };
    const drop = () => {
        cancelRest?.();
        cancelRest = null;
        card = null;
        offersEnd = false;
        hold(0);
    };
    const reachEnd = () => {
        drop();
        wentToEnd = true;
        options.keepPlace();
        options.onReachedEnd();
    };
    const keepPlaceAtRest = () => {
        cancelRest = null;
        const now = measure();
        if (!now || now.length !== settled?.length) return;
        if (card !== null && held === 0 && now.below <= 1) reachEnd();
        else options.keepPlace();
    };
    const waitForRest = () => {
        cancelRest?.();
        cancelRest = afterDelay(REST_MS, keepPlaceAtRest);
    };
    const offerEnd = (now: Place | null) => {
        if (!now || held === 0 || offersEnd || -now.below <= TIMELINE_FOLLOW_REARM_THRESHOLD_PX) return;
        offersEnd = true;
        options.onGap();
    };
    const settleAt = (now: Place, arrived: boolean) => {
        settled = now;
        if (card === null) return;
        waitForRest();
        hold(now.below >= 0 ? 0 : Math.min(held, Math.ceil(-now.below) + SLACK_PX));
        const pushedByCard = card === 'open' && isNearEnd() && climbed <= TIMELINE_FOLLOW_REARM_THRESHOLD_PX;
        if (held > 0) {
            offerEnd(now);
        } else if (now.below <= 1) {
            if (arrived || now.scroll <= 0) reachEnd();
        } else if (now.below > TIMELINE_FOLLOW_REARM_THRESHOLD_PX && !pushedByCard) {
            drop();
            options.keepPlace();
            if (isNearEnd()) options.onLeftEnd();
        }
    };

    const settle = () => {
        const now = measure();
        if (!now) return;
        const before = settled ?? now;
        const broughtByLess = now.length < before.length && isReader() && isNearEnd();
        wentToEnd = now.below <= 1 && (wentToEnd || !broughtByLess);
        const clamped = held === 0 && now.scroll < before.scroll;
        settleAt(now, clamped);
    };
    const observer = globalThis.ResizeObserver ? new ResizeObserver(settle) : null;
    const settleThisFrame = () => {
        observer?.disconnect();
        for (const element of [content, node]) if (element) observer?.observe(element);
    };
    settleThisFrame();

    const stopRoomChange = onCardRoomChange(node, ({ from, to }) => {
        const now = isReader() ? measure() : null;
        if (!now) return;
        const atVeryEnd = card === null && now.below <= 1;
        settleThisFrame();
        if (atVeryEnd) options.keepPlace();
        if (from > to && atVeryEnd && wentToEnd) return waitForRest();
        if (from > to) hold(held + from - to + SLACK_PX);
        if (card !== 'open') climbed = from > 0 ? now.below : 0;
        card = to > 0 ? 'open' : 'closed';
        queueMicrotask(() => offerEnd(measure()));
    });

    const handleScroll = () => {
        const now = measure();
        const listStillToCorrect = now?.length !== settled?.length;
        if (!now || !settled || listStillToCorrect || now.scroll === settled.scroll) return;
        climbed += settled.scroll - now.scroll;
        wentToEnd = now.below <= 1;
        settleAt(now, now.scroll > settled.scroll);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
        if (held === 0 || !isScrollToEndKey(node, event)) return;
        cancelKey?.();
        cancelKey = onNextFrame(() => { if (!event.defaultPrevented) options.goToEnd(); });
    };
    node.addEventListener('scroll', handleScroll, { passive: true });
    node.addEventListener('keydown', handleKeyDown);

    return {
        decidesEnd: () => card !== null,
        drop,
        dispose: () => {
            drop();
            cancelKey?.();
            observer?.disconnect();
            stopRoomChange();
            node.removeEventListener('scroll', handleScroll);
            node.removeEventListener('keydown', handleKeyDown);
        },
    };
};

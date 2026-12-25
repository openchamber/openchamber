import { messageLinkOffsetTop } from './messageViewportAnchor';
import { TIMELINE_FOLLOW_REARM_THRESHOLD_PX } from './timelineScrollAnchoring';

export const resolveFollowStop = (
    target: number,
    stop: { readonly limit: number; readonly bottom: number },
    visibleLength: number,
): { target: number; hold: boolean } => (
    target > stop.limit + 1 && stop.bottom - stop.limit > visibleLength
        ? { target: stop.limit, hold: true }
        : { target, hold: false }
);

export const resolvePageRevealTarget = (
    page: { readonly top: number; readonly bottom: number },
    scroll: number,
    visibleLength: number,
    topGap: number,
    tallShows: 'start' | 'end' = 'start',
): number | null => {
    const fits = page.bottom - page.top <= visibleLength - topGap;
    const showEnd = fits ? page.bottom > scroll + visibleLength : tallShows === 'end';
    const target = showEnd
        ? page.bottom - visibleLength
        : !fits || page.top < scroll + topGap ? page.top - topGap : null;
    if (target === null) return null;
    const clamped = Math.max(0, target);
    return Math.abs(clamped - scroll) <= 1 ? null : clamped;
};

export const aimWaitingPageReveal = (
    node: HTMLElement,
    block: HTMLElement,
    footerSize: number,
): { target: number; reachesEnd: boolean } | null => {
    const offset = node.scrollTop - node.getBoundingClientRect().top;
    const rect = block.getBoundingClientRect();
    const page = { top: rect.top + offset, bottom: rect.bottom + offset };
    const topGap = messageLinkOffsetTop(node);
    const composerBand = block.closest('[data-list-row="footer"]')?.querySelector('[data-tail-reserve]') ?? null;
    const visibleLength = node.clientHeight - (composerBand ? composerBand.getBoundingClientRect().height : footerSize);
    const target = resolvePageRevealTarget(page, node.scrollTop, visibleLength, topGap, composerBand ? 'end' : 'start');
    if (target === null) return null;
    const end = node.scrollHeight - node.clientHeight;
    const shownAtEnd = composerBand !== null || page.top - topGap >= end;
    return { target, reachesEnd: end - target <= TIMELINE_FOLLOW_REARM_THRESHOLD_PX && shownAtEnd };
};

export const isAtRestEnd = (node: HTMLElement): boolean => node.scrollHeight - node.clientHeight - node.scrollTop <= 1;

export const pinEndAtRest = (node: HTMLElement): void => {
    if (!isAtRestEnd(node)) node.scrollTop = node.scrollHeight - node.clientHeight;
};

const shownAtEnd = new WeakSet<HTMLElement>();

export const markShownAtEnd = (node: HTMLElement, atEnd: boolean): void => {
    if (atEnd) shownAtEnd.add(node);
    else shownAtEnd.delete(node);
};

export const takeShownAtEnd = (node: HTMLElement): boolean => shownAtEnd.delete(node);

export const pinEndOnEntry = (node: HTMLElement, liveFollow: { readonly passStop: () => void } | null): void => {
    pinEndAtRest(node);
    liveFollow?.passStop();
};

let reducedMotionQuery: MediaQueryList | null | undefined;
const prefersReducedMotion = (): boolean => {
    if (reducedMotionQuery === undefined) {
        const browserWindow = globalThis.window;
        reducedMotionQuery = browserWindow?.matchMedia
            ? browserWindow.matchMedia('(prefers-reduced-motion: reduce)')
            : null;
    }
    return reducedMotionQuery?.matches === true;
};
export const followScrollBehavior = (): ScrollBehavior => (prefersReducedMotion() ? 'auto' : 'smooth');

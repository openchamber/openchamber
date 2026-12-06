export const resolvePageRevealTarget = (
    page: { readonly top: number; readonly bottom: number },
    scroll: number,
    visibleLength: number,
    topGap: number,
): number | null => {
    const fits = page.bottom - page.top <= visibleLength - topGap;
    const target = fits && page.bottom > scroll + visibleLength
        ? page.bottom - visibleLength
        : !fits || page.top < scroll + topGap ? page.top - topGap : null;
    if (target === null) return null;
    const clamped = Math.max(0, target);
    return Math.abs(clamped - scroll) <= 1 ? null : clamped;
};

export const pinEndAtRest = (node: HTMLElement): void => {
    const end = node.scrollHeight - node.clientHeight;
    if (end - node.scrollTop <= 1) return;
    node.scrollTop = end;
};

let reducedMotionQuery: MediaQueryList | null | undefined;
export const prefersReducedMotion = (): boolean => {
    if (reducedMotionQuery === undefined) {
        const browserWindow = globalThis.window;
        reducedMotionQuery = browserWindow?.matchMedia
            ? browserWindow.matchMedia('(prefers-reduced-motion: reduce)')
            : null;
    }
    return reducedMotionQuery?.matches === true;
};
export const followScrollBehavior = (): ScrollBehavior => (prefersReducedMotion() ? 'auto' : 'smooth');

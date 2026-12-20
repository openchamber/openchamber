import { isDesktopShell } from '@/lib/desktop';

const OUTSIDE_VIEWPORT = 'data-code-actions-outside-viewport';
const BLUR_MARGIN = 192;
const observers = new WeakMap<HTMLElement, { observer: IntersectionObserver; targets: Set<HTMLElement>; connected: boolean }>();

function releaseVisibleBlur(root: HTMLElement, targets: Set<HTMLElement>) {
    const viewport = root.getBoundingClientRect();
    const shown = [...targets].filter((target) => {
        if (!target.hasAttribute(OUTSIDE_VIEWPORT)) return false;
        const box = target.getBoundingClientRect();
        return box.bottom >= viewport.top && box.top <= viewport.bottom;
    });
    for (const target of shown) target.removeAttribute(OUTSIDE_VIEWPORT);
}

export function connectCodeActionBlur(root: HTMLElement): () => void {
    if (!isDesktopShell() || !globalThis.IntersectionObserver) return () => {};
    let state = observers.get(root);
    if (!state) {
        const observer = new IntersectionObserver((entries) => {
            for (const { target, isIntersecting } of entries) {
                target.toggleAttribute(OUTSIDE_VIEWPORT, !isIntersecting);
            }
        }, { root, rootMargin: `${BLUR_MARGIN}px 0px` });
        state = { observer, targets: new Set(), connected: false };
        observers.set(root, state);
    }
    const { observer, targets } = state;
    state.connected = true;
    for (const element of targets) {
        element.removeAttribute(OUTSIDE_VIEWPORT);
        observer.observe(element);
    }
    let lastTop = root.scrollTop;
    const onScroll = () => {
        const top = root.scrollTop;
        if (Math.abs(top - lastTop) >= BLUR_MARGIN / 2) releaseVisibleBlur(root, targets);
        lastTop = top;
    };
    root.addEventListener('scroll', onScroll, { passive: true });
    return () => {
        state.connected = false;
        root.removeEventListener('scroll', onScroll);
        observer.disconnect();
    };
}

export function limitCodeActionBlur(element: HTMLElement): () => void {
    if (!isDesktopShell()) return () => {};
    let state: ReturnType<typeof observers.get>;
    let disposed = false;
    queueMicrotask(() => {
        if (disposed) return;
        const transcript = element.closest<HTMLElement>('[data-transcript]');
        if (!transcript) return;
        state = observers.get(transcript);
        state?.targets.add(element);
        if (state?.connected) state.observer.observe(element);
    });
    return () => {
        disposed = true;
        state?.targets.delete(element);
        state?.observer.unobserve(element);
    };
}

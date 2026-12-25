const CHAT_STRIP_ATTR = 'data-chat-strip';

function forEachChatStrip(bound: Element, visit: (strip: Element) => void): void {
    for (const child of bound.children) {
        if (child.hasAttribute(CHAT_STRIP_ATTR)) {
            visit(child);
        }
    }
}

function stripHeight(bound: Element, strip: Element): number {
    const view = bound.ownerDocument.defaultView;
    if (view && strip instanceof view.HTMLElement) return strip.offsetHeight;
    return strip.clientHeight;
}

export function getComposerBoundTop(bound: Element | null | undefined): number | undefined {
    if (!bound) return undefined;
    let top = bound.getBoundingClientRect().top;
    forEachChatStrip(bound, (strip) => {
        const rect = strip.getBoundingClientRect();
        if (rect.height > 0 && rect.bottom > top) {
            top = rect.bottom;
        }
    });
    return top;
}

export function getComposerBoundHeight(bound: Element | null | undefined): number | undefined {
    if (!bound || bound.clientHeight <= 0) return undefined;
    let stripsHeight = 0;
    forEachChatStrip(bound, (strip) => {
        const height = stripHeight(bound, strip);
        if (height > 0) stripsHeight += height;
    });
    return Math.max(0, bound.clientHeight - stripsHeight);
}

export function observeComposerBoundStrips(
    bound: Element | null | undefined,
    onChange: () => void,
): () => void {
    if (!bound) return () => {};
    const observed = new Set<Element>();
    const ResizeObserverCtor = globalThis.ResizeObserver ?? bound.ownerDocument.defaultView?.ResizeObserver;
    const resizeObserver = ResizeObserverCtor ? new ResizeObserverCtor(onChange) : null;

    const unobserveStrip = (strip: Element) => {
        if (!resizeObserver) return;
        const unobserve: ResizeObserver['unobserve'] | undefined = resizeObserver.unobserve;
        if (unobserve) {
            unobserve.call(resizeObserver, strip);
            return;
        }
        resizeObserver.disconnect();
        for (const remaining of observed) {
            if (remaining !== strip) resizeObserver.observe(remaining);
        }
    };

    const sync = (notify: boolean) => {
        const next = new Set<Element>();
        forEachChatStrip(bound, (strip) => next.add(strip));
        let changed = next.size !== observed.size;
        for (const strip of [...observed]) {
            if (!next.has(strip)) {
                observed.delete(strip);
                unobserveStrip(strip);
                changed = true;
            }
        }
        for (const strip of next) {
            if (!observed.has(strip)) {
                observed.add(strip);
                resizeObserver?.observe(strip);
                changed = true;
            }
        }
        if (notify && changed) onChange();
    };

    sync(false);

    const MutationObserverCtor = globalThis.MutationObserver ?? bound.ownerDocument.defaultView?.MutationObserver;
    const mutationObserver = MutationObserverCtor
        ? new MutationObserverCtor(() => sync(true))
        : null;
    mutationObserver?.observe(bound, { childList: true });

    return () => {
        mutationObserver?.disconnect();
        resizeObserver?.disconnect();
        observed.clear();
    };
}

interface ComposerHeightLimitOptions {
    maxLinesHeight: number;
    boundHeight?: number;
    surroundingHeight?: number;
    boundGapPx?: number;
    minHeight?: number;
}

export function getComposerHeightLimit(options: ComposerHeightLimitOptions): number {
    const {
        maxLinesHeight,
        boundHeight,
        surroundingHeight,
        boundGapPx = 0,
        minHeight,
    } = options;
    let limit = maxLinesHeight;
    if (boundHeight !== undefined && surroundingHeight !== undefined) {
        const available = boundHeight - surroundingHeight - boundGapPx;
        if (minHeight !== undefined) {
            limit = Math.min(limit, Math.max(available, minHeight));
        } else if (available > 0) {
            limit = Math.min(limit, available);
        }
    }
    return limit;
}

export const CARET_HEIGHT_SCALE = 1.15;
const CARET_REVEAL_MARGIN_PX = 5;

export function getComposerCaretRoom(lineHeight: number): number {
    return Math.ceil(lineHeight * CARET_HEIGHT_SCALE) + CARET_REVEAL_MARGIN_PX;
}

export function getPinnedComposerHeightLimit(maxLinesHeight: number, available: number, lineHeight: number): number {
    return Math.min(maxLinesHeight, Math.max(available, getComposerCaretRoom(lineHeight)));
}

interface PinnedVisibleHeightOptions {
    viewportTop: number;
    viewportHeight: number;
    layoutHeight: number;
    boundTop?: number;
}

export function getPinnedComposerVisibleHeight({ viewportTop, viewportHeight, layoutHeight, boundTop }: PinnedVisibleHeightOptions): number {
    const bottom = Math.min(viewportTop + viewportHeight, layoutHeight);
    const top = Math.max(viewportTop, boundTop ?? 0);
    return Math.max(0, bottom - top);
}

export function isComposerContentCapped(contentHeight: number, cap: number, lineHeight: number): boolean {
    return contentHeight - cap > lineHeight / 2;
}

interface ComposerHostHeightLimitOptions {
    maxLinesHeight: number;
    editorHeight: number;
    renderedScrollHeight: number;
    boundHeight?: number;
    branchHeight?: number;
    hostHeight?: number;
    boundGapPx?: number;
    minHeight?: number;
}

export function getComposerHostHeightLimit(options: ComposerHostHeightLimitOptions): number {
    const {
        maxLinesHeight,
        editorHeight,
        renderedScrollHeight,
        boundHeight,
        branchHeight,
        hostHeight,
        boundGapPx,
        minHeight,
    } = options;
    const editorChrome = Math.max(0, editorHeight - renderedScrollHeight);
    const surroundingHeight = branchHeight !== undefined && hostHeight !== undefined
        ? Math.max(0, branchHeight - hostHeight)
        : undefined;
    return getComposerHeightLimit({
        maxLinesHeight: maxLinesHeight + editorChrome,
        boundHeight,
        surroundingHeight,
        boundGapPx,
        minHeight,
    });
}

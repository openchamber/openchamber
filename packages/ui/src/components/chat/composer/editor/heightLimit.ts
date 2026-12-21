interface ComposerHeightLimitOptions {
    maxLinesHeight: number;
    boundHeight?: number;
    surroundingHeight?: number;
    boundGapPx?: number;
}

export function getComposerHeightLimit(options: ComposerHeightLimitOptions): number {
    const {
        maxLinesHeight,
        boundHeight,
        surroundingHeight,
        boundGapPx = 0,
    } = options;
    let limit = maxLinesHeight;
    if (boundHeight !== undefined && surroundingHeight !== undefined) {
        const available = boundHeight - surroundingHeight - boundGapPx;
        if (available > 0) limit = Math.min(limit, available);
    }
    return limit;
}

export const CARET_HEIGHT_SCALE = 1.15;
const CARET_REVEAL_MARGIN_PX = 5;

export function getPinnedComposerHeightLimit(maxLinesHeight: number, available: number, lineHeight: number): number {
    const caretRoom = Math.ceil(lineHeight * CARET_HEIGHT_SCALE) + CARET_REVEAL_MARGIN_PX;
    return Math.min(maxLinesHeight, Math.max(available, caretRoom));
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
    });
}

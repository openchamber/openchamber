import React from 'react';

import { getComposerHostHeightLimit } from '@/components/chat/composer/editor/heightLimit';

// React finds the editor's parts under hostRef (`.cm-content`, `[data-chat-input]`, `.cm-scroller`)
// and the bound with closest(boundSelector), reads the line height from computed style and the
// heights from offsetHeight/clientHeight, and measures again through a ResizeObserver. NSH has no
// DOM to query and no computed styles, so the unit hands in the same numbers from its own layout:
// each from the onLayout of the view that stands for that element, the line height from the
// input's typography. A new layout object (a layout event) measures again, as the observer did.
export interface ComposerHeightLayout {
    // The editor text's line height (React: the content's computed line-height).
    lineHeight: number;
    // The chat input box (React: [data-chat-input="true"]'s offsetHeight).
    editorHeight: number;
    // The text view inside it (React: .cm-scroller's offsetHeight).
    renderedScrollHeight: number;
    // Only where the composer sits under a bound (React: a boundSelector that closest() found).
    bound?: {
        // The bound's own height (clientHeight).
        boundHeight: number;
        // The bound's child that holds the composer (offsetHeight).
        branchHeight: number;
        // The composer host (offsetHeight).
        hostHeight: number;
    };
}

interface UseComposerHeightLimitOptions {
    active: boolean;
    disabled?: boolean;
    // null while the unit has not laid out its parts yet (React: a part not found under hostRef).
    layout: ComposerHeightLayout | null;
    maxLines: number;
    boundGapPx?: number;
}

export function useComposerHeightLimit(options: UseComposerHeightLimitOptions): number | null {
    const {
        active,
        disabled = false,
        layout,
        maxLines,
        boundGapPx = 0,
    } = options;
    const [heightLimit, setHeightLimit] = React.useState<number | null>(null);
    const measured = layout !== null;
    const lineHeight = layout?.lineHeight;
    const editorHeight = layout?.editorHeight ?? 0;
    const renderedScrollHeight = layout?.renderedScrollHeight ?? 0;
    const bounded = layout?.bound !== undefined;
    const boundHeight = layout?.bound?.boundHeight;
    const branchHeight = layout?.bound?.branchHeight;
    const hostHeight = layout?.bound?.hostHeight;

    React.useLayoutEffect(() => {
        if (!active || disabled) {
            setHeightLimit(null);
            return;
        }
        if (!measured || lineHeight === undefined) return;
        if (!Number.isFinite(lineHeight) || lineHeight <= 0) return;
        const next = getComposerHostHeightLimit({
            maxLinesHeight: lineHeight * maxLines,
            editorHeight,
            renderedScrollHeight,
            boundHeight,
            branchHeight: bounded ? branchHeight : undefined,
            hostHeight: bounded ? hostHeight : undefined,
            boundGapPx,
        });
        setHeightLimit((previous) => (previous === next ? previous : next));
    }, [active, boundGapPx, boundHeight, bounded, branchHeight, disabled, editorHeight, hostHeight, lineHeight, maxLines, measured, renderedScrollHeight]);

    return heightLimit;
}

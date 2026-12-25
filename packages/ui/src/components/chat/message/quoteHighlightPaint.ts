export const MARK_HIGHLIGHT = 'oc-chat-quote';
export const FOCUS_HIGHLIGHT = 'oc-chat-quote-focus';
export const QUESTION_HIGHLIGHT = 'oc-chat-question';

const supportsHighlights = (): boolean => 'Highlight' in window && 'highlights' in CSS;

export type PaintOwner = { readonly layer: 'marks' | 'focus' | 'flash' | 'early' };

const paintedRanges = new Map<string, Map<PaintOwner, Range[]>>();

export function paint(name: string, owner: PaintOwner, ranges: Range[]): void {
    if (!supportsHighlights()) return;
    const owners = paintedRanges.get(name) ?? new Map<PaintOwner, Range[]>();
    if (ranges.length > 0) {
        owners.set(owner, ranges);
    } else {
        owners.delete(owner);
    }
    paintedRanges.set(name, owners);

    const all = [...owners.values()].flat();
    if (all.length === 0) {
        CSS.highlights.delete(name);
        return;
    }
    const highlight = new Highlight(...all);
    highlight.priority = name === FOCUS_HIGHLIGHT ? 1 : 0;
    CSS.highlights.set(name, highlight);
}

import React from 'react';
import type { TextLayoutLine } from 'nsh';

// React measures the placeholder with a canvas in the editor's computed font and compares it with
// the editor content's width less its padding, again on every resize and once the fonts load.
// NSH has neither a canvas outside <Canvas> nor computed styles, so the unit measures both in its
// own layout and hands them in: `textWidth` from a probe <Text> of the placeholder in the input's
// typography that does not wrap (`whitespace-nowrap`, its `onTextLayout` lines through
// placeholderLineWidth), `availableWidth` from the input's onLayout less its horizontal padding.
// Both events fire again when the width, the font or the text changes, as the observers did.
export type PlaceholderMeasure = {
    // The text the probe laid out: a measure of an earlier placeholder is not this one's.
    text: string;
    textWidth: number;
    availableWidth: number;
};

export function placeholderLineWidth(lines: readonly TextLayoutLine[]): number {
    return lines.reduce((widest, line) => Math.max(widest, line.bounds.size.width), 0);
}

export function usePlaceholderFitsOneLine(
    measure: PlaceholderMeasure | null,
    text: string,
): boolean {
    const [fits, setFits] = React.useState(true);
    const measuredText = measure?.text;
    const textWidth = measure?.textWidth;
    const availableWidth = measure?.availableWidth;

    React.useLayoutEffect(() => {
        if (measuredText !== text || textWidth === undefined || availableWidth === undefined) return;
        if (availableWidth <= 0) return;
        const next = textWidth <= availableWidth;
        setFits((previous) => (previous === next ? previous : next));
    }, [availableWidth, measuredText, text, textWidth]);

    return fits;
}

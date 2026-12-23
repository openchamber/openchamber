import type { TransactionSpec } from '@codemirror/state';
import type { BlockInfo, EditorView } from '@codemirror/view';
import type { MouseEvent } from 'react';

import { forwardPressFocus } from '@/lib/guests/frame-keyboard';

type ComposerHostMouseDownEvent = Pick<
    MouseEvent,
    'target' | 'clientX' | 'clientY' | 'preventDefault'
> & { nativeEvent: Event };

type ComposerHostView = Pick<
    EditorView,
    'state' | 'contentDOM' | 'documentTop' | 'defaultLineHeight' | 'posAtCoords' | 'focus'
> & {
    lineBlockAt: (position: number) => Pick<BlockInfo, 'top' | 'bottom'>;
    dispatch: (spec: TransactionSpec) => void;
};

export function handleComposerHostMouseDown(
    view: ComposerHostView | null,
    event: ComposerHostMouseDownEvent,
): void {
    if (!view || view.state.readOnly || !view.contentDOM.isContentEditable) return;
    if (view.contentDOM.contains(event.target as Node)) return;
    if (globalThis.Element && event.target instanceof globalThis.Element && event.target.closest('[data-overlay-scrollbar-thumb]')) {
        return;
    }

    forwardPressFocus(event.nativeEvent, view.contentDOM);
    event.preventDefault();
    const position = view.posAtCoords({ x: event.clientX, y: clampToText(view, event.clientY) })
        ?? view.state.doc.length;
    view.focus();
    view.dispatch({ selection: { anchor: position } });
}

function clampToText(view: ComposerHostView, y: number): number {
    const halfLine = view.defaultLineHeight / 2;
    const firstLineMiddle = view.documentTop + view.lineBlockAt(0).top + halfLine;
    const lastLineMiddle = view.documentTop
        + view.lineBlockAt(view.state.doc.length).bottom - halfLine;
    return Math.min(Math.max(y, firstLineMiddle), lastLineMiddle);
}

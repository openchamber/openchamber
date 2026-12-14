import React from 'react';
import type { ScrollRef, ViewRef } from 'nsh';
import type { ComposerEditorHandle as DomComposerEditorHandle } from '@/components/chat/composer/editor/ComposerEditor';
import { createComposerEditorViewStore } from '@/components/chat/composer/editor/viewStore';

/**
 * The handle a ported composer editor unit puts in `composerRef`: packages/ui's
 * `ComposerEditorHandle` with the scroller as the native `ScrollRef` instead of a DOM element.
 * Value and selection reads stay synchronous, so the unit answers them from the text and
 * selection its native input last reported (`onChange`, `onSelectionChange`), and `caretCoords`
 * from the caret box it last measured, or `null` before one.
 */
export interface ComposerEditorHandle extends Omit<DomComposerEditorHandle, 'getScrollDOM'> {
    getScrollDOM(): ScrollRef | null;
}

/** The node packages/ui keeps as the composer's `<form>`: in NSH, the composer's root native view. */
export type ComposerFormNode = ViewRef;

export function useComposerEditorState() {
    const composerRef = React.useRef<ComposerEditorHandle>(null);
    // NSH: no CodeMirror view is ever mounted, so `view` stays null and the cleanup below is the
    // same no-op it is in React before the editor mounts.
    const composerViewStore = React.useRef(createComposerEditorViewStore()).current;

    React.useEffect(() => () => {
        composerViewStore.view?.destroy();
        composerViewStore.view = null;
    }, [composerViewStore]);

    const composerFormRef = React.useRef<ComposerFormNode | null>(null);
    const cursorPosRef = React.useRef(0);
    const shellTriggerNormalizationRef = React.useRef(false);

    return {
        composerRef, composerViewStore, composerFormRef, cursorPosRef, shellTriggerNormalizationRef,
    };
}

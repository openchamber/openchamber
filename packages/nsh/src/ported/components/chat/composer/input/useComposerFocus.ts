import type { useComposerSessionScope } from '@/components/chat/composer/input/useComposerSessionScope';
import type { useComposerPreferences } from '@/components/chat/composer/input/useComposerPreferences';
import type { useComposerMobilePanels } from '@/components/chat/composer/input/useComposerMobilePanels';
import type { useComposerColumn } from '@/components/chat/composer/input/useComposerColumn';
import type { ChatInputProps } from '@/components/chat/composer/input/chatInputProps';
import React from 'react';
import type { useComposerEditorState } from './useComposerEditorState';

/**
 * Where the focused text field sits, which React reads from the DOM tree around
 * `document.activeElement`. NSH views have no ancestry JS can walk, so the unit that owns the
 * column and the rename form answers these.
 */
export type ComposerFocusPlacement = {
    /** React: the `[data-chat-column]` around the composer's form contains `document.activeElement`. */
    insideChatColumn: () => boolean;
    /** React: `document.activeElement` is inside a `[data-session-rename-form]`. */
    inSessionRenameForm: () => boolean;
};

type Dependencies = {
    props: Pick<ChatInputProps, 'active'>;
    sessionScope: Pick<ReturnType<typeof useComposerSessionScope>, 'currentSessionId'>;
    preferences: Pick<ReturnType<typeof useComposerPreferences>, 'isMobile'>;
    column: Pick<ReturnType<typeof useComposerColumn>, 'columnPinned'>;
    editorState: Pick<ReturnType<typeof useComposerEditorState>, 'composerFormRef' | 'composerRef'>;
    mobilePanels: Pick<ReturnType<typeof useComposerMobilePanels>, 'setMobileControlsPanel'>;
    /**
     * NSH only. Without it a pinned column never takes the focus (no field can be shown to be in
     * it) and a focused rename form is not protected.
     */
    focusPlacement?: ComposerFocusPlacement;
};

const NO_PLACEMENT: ComposerFocusPlacement = {
    insideChatColumn: () => false,
    inSessionRenameForm: () => false,
};

// React waits one animation frame so the column's layout settles; a zero timer is NSH's next turn,
// after this turn's view changes are applied.
const FOCUS_DELAY_MS = 0;

export function useComposerFocus({
    props, sessionScope, preferences, column, editorState, mobilePanels, focusPlacement,
}: Dependencies) {
    const { active } = props;
    const { currentSessionId } = sessionScope;
    const { isMobile } = preferences;
    const { columnPinned } = column;
    const { composerRef } = editorState;
    const { setMobileControlsPanel } = mobilePanels;
    const placement = focusPlacement ?? NO_PLACEMENT;
    const placementRef = React.useRef(placement);
    placementRef.current = placement;

    React.useEffect(() => {
        if (!active || !currentSessionId || isMobile) return;
        const timer = setTimeout(() => {
            if (columnPinned && !placementRef.current.insideChatColumn()) return;
            if (placementRef.current.inSessionRenameForm()) return;
            composerRef.current?.focus();
        }, FOCUS_DELAY_MS);
        return () => clearTimeout(timer);
    }, [active, columnPinned, currentSessionId, isMobile, composerRef]);

    React.useEffect(() => {
        if (!isMobile) {
            setMobileControlsPanel(null);
        }
    }, [isMobile, setMobileControlsPanel]);
}

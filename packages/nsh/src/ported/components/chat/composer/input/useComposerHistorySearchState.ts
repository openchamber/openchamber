import React from 'react';
import type { ComposerFormNode } from './useComposerEditorState';

export function useComposerHistorySearchState(composerFormRef: React.RefObject<ComposerFormNode | null>) {
    const [promptHistorySearch, setPromptHistorySearch] = React.useState<{
        identity: string;
        initialQuery: string;
        olderRequest: number;
    } | null>(null);

    // NSH: the owner is the composer's root native view (a ViewRef), not the <form> element.
    const [promptHistorySearchOwner, setPromptHistorySearchOwner] = React.useState<ComposerFormNode | null>(null);

    const [historyFocusPending, setHistoryFocusPending] = React.useState(false);

    // Pass as the root view's `ref`: NSH calls a ref callback with the node once it mounts.
    const setPromptHistorySearchForm = React.useCallback((node: ComposerFormNode | null) => {
        composerFormRef.current = node;
        setPromptHistorySearchOwner(node);
    }, [composerFormRef]);

    return {
        promptHistorySearch, setPromptHistorySearch, promptHistorySearchOwner, historyFocusPending,
        setHistoryFocusPending, setPromptHistorySearchForm,
    };
}

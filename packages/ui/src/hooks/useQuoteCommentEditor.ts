import React from 'react';

import { useStackedCommentField } from '@/hooks/useStackedCommentField';
import { discardFieldDictations, useFieldRecording } from '@/lib/dictation/fieldDictation';

const MAX_FIELD_HEIGHT_PX = 120;

export const useQuoteCommentEditor = (
    comment: string,
    editing: boolean,
    inputRef: React.RefObject<HTMLTextAreaElement | null>,
) => {
    const [draft, setDraft] = React.useState(comment);
    const fieldKey = `chat-quote-comment:${React.useId()}`;
    const dictating = Boolean(useFieldRecording(fieldKey));
    const stacked = useStackedCommentField(inputRef, editing && Boolean(draft));

    React.useLayoutEffect(() => {
        const element = inputRef.current;
        if (!element) return;
        element.style.height = 'auto';
        element.style.height = `${Math.min(element.scrollHeight, MAX_FIELD_HEIGHT_PX)}px`;
    }, [inputRef, draft, editing, stacked, dictating]);

    React.useEffect(() => {
        if (!editing) return;
        setDraft(comment);
        queueMicrotask(() => {
            const element = inputRef.current;
            if (!element) return;
            element.focus();
            element.setSelectionRange(element.value.length, element.value.length);
        });
        return () => discardFieldDictations(fieldKey);
        // oxlint-disable-next-line react-hooks/exhaustive-deps
    }, [editing]);

    return { draft, setDraft, fieldKey, dictating, stacked };
};

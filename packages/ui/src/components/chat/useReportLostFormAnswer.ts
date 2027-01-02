import React from 'react';
import { toast } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import type { FormField } from '@/lib/opencode/model';
import { useInputStore } from '@/sync/input-store';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useChatColumnActions, useChatSessionSelection } from './chatColumnSession';
import { type FormValues, valueOf, visibleFields } from './formCardState';

const typedText = (fields: readonly FormField[], values: FormValues): string => (
    visibleFields(fields, values).flatMap((field) => {
        const value = valueOf(values, field.key);
        const typed = (field.type === 'string' && (!field.options?.length || value.custom))
            || (field.type === 'multiselect' && value.custom);
        const text = typed ? value.text.trim() : '';
        return text ? [text] : [];
    }).join('\n\n')
);

const putInMessageBox = (text: string, sessionId: string | null, pinned: boolean) => {
    const put = () => useInputStore.getState().setPendingInputText(text, 'append', pinned ? sessionId : null);
    if (pinned || useSessionUIStore.getState().currentSessionId === sessionId) {
        put();
        return;
    }
    const stop = useSessionUIStore.subscribe((state) => {
        if (state.currentSessionId !== sessionId) return;
        stop();
        put();
    });
};

export function useReportLostFormAnswer() {
    const { t } = useI18n();
    const { sessionId } = useChatSessionSelection();
    const { pinned } = useChatColumnActions();
    return React.useCallback((fields: readonly FormField[], values: FormValues) => {
        toast.error(t('overview.toast.answerGone'));
        const text = typedText(fields, values);
        if (text) putInMessageBox(text, sessionId, pinned);
    }, [pinned, sessionId, t]);
}

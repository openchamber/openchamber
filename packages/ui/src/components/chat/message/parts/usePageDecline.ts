import React from 'react';
import { isChatActionUnavailable } from '@/components/connection/connectionRecovery';
import { toast } from '@/components/ui';
import { useConfirmDialog } from '@/components/ui/confirm-dialog';
import { useLatestRef } from '@/hooks/useLatestRef';
import { useI18n } from '@/lib/i18n';
import { answerRenderedPage } from '@/lib/renderPageAnswer';

export type PageDecline = 'idle' | 'sending' | 'declined';

export function usePageDecline(
    sessionId: string,
    callId: string,
    canDecline: boolean,
): [PageDecline, (hasNote: boolean) => Promise<boolean>, React.ReactNode] {
    const { t } = useI18n();
    const { confirm, dialog } = useConfirmDialog();
    const [state, setState] = React.useState<PageDecline>('idle');
    const stateRef = React.useRef<PageDecline>('idle');
    const confirmingRef = React.useRef(false);
    const canDeclineRef = useLatestRef(canDecline);

    const decline = React.useCallback(async (hasNote: boolean): Promise<boolean> => {
        if (isChatActionUnavailable() || stateRef.current !== 'idle' || confirmingRef.current || !canDeclineRef.current) {
            return false;
        }
        if (hasNote) {
            confirmingRef.current = true;
            let confirmed = false;
            try {
                confirmed = await confirm({
                    title: t('chat.htmlRender.declineDiscardTitle'),
                    message: t('chat.htmlRender.declineDiscardMessage'),
                    action: t('chat.htmlRender.declineDiscardAction'),
                    destructive: true,
                });
            } finally {
                confirmingRef.current = false;
            }
            if (!confirmed || isChatActionUnavailable() || stateRef.current !== 'idle' || !canDeclineRef.current) {
                return false;
            }
        }
        stateRef.current = 'sending';
        setState('sending');
        try {
            await answerRenderedPage({ sessionId, callId, declined: true });
            stateRef.current = 'declined';
            setState('declined');
            return true;
        } catch (error) {
            stateRef.current = 'idle';
            setState('idle');
            const message = error instanceof Error ? error.message : String(error);
            toast.error(t('chat.htmlRender.answerFailed'), { description: message });
            return false;
        }
    }, [callId, canDeclineRef, confirm, sessionId, t]);

    return [state, decline, dialog];
}

import React from 'react';

import { toast } from '@/components/ui';
import { copyTextToClipboard } from '@/lib/clipboard';
import { useI18n } from '@/lib/i18n';
import { resolveSessionLinkForm } from '@/lib/sessionLinkForm';
import { buildSessionTargetLink } from '@/lib/sessionLinks';

export const useCopyMessageLink = (sessionId: string | undefined, messageId: string): (() => void) | undefined => {
    const { t } = useI18n();
    return React.useMemo(() => copyMessageLinkAction(sessionId, messageId, t), [messageId, sessionId, t]);
};

export function copyMessageLinkAction(sessionId: string | undefined, messageId: string, t: ReturnType<typeof useI18n>['t']) {
    const form = sessionId ? resolveSessionLinkForm() : null;
    const link = sessionId && form ? buildSessionTargetLink(sessionId, messageId, form) : null;
    if (!link) return undefined;
    return () => {
        void copyTextToClipboard(link).then((result) => {
            if (result.ok) {
                toast.success(t('chat.messageBody.toast.linkCopied'));
            } else {
                toast.error(t('chat.messageBody.toast.linkCopyFailed'));
            }
        });
    };
}

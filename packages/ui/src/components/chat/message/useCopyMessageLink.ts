import React from 'react';

import { toast } from '@/components/ui';
import { copyTextToClipboard } from '@/lib/clipboard';
import { useI18n } from '@/lib/i18n';
import { resolveSessionLinkForm } from '@/lib/sessionLinkForm';
import { buildSessionTargetLink } from '@/lib/sessionLinks';

type Translate = ReturnType<typeof useI18n>['t'];

export const useCopyMessageLink = (sessionId: string | undefined, messageId: string): (() => Promise<boolean>) | undefined => {
    const { t } = useI18n();
    return React.useMemo(() => messageLinkCopier(sessionId, messageId, t), [messageId, sessionId, t]);
};

export function copyMessageLinkAction(sessionId: string | undefined, messageId: string, t: Translate) {
    const copy = messageLinkCopier(sessionId, messageId, t);
    if (!copy) return undefined;
    return () => {
        void copy().then((copied) => {
            if (copied) toast.success(t('chat.messageBody.toast.linkCopied'));
        });
    };
}

export function messageLinkCopier(sessionId: string | undefined, messageId: string, t: Translate) {
    const form = sessionId ? resolveSessionLinkForm() : null;
    const link = sessionId && form ? buildSessionTargetLink(sessionId, messageId, form) : null;
    if (!link) return undefined;
    return async () => {
        const result = await copyTextToClipboard(link);
        if (!result.ok) toast.error(t('chat.messageBody.toast.linkCopyFailed'));
        return result.ok;
    };
}

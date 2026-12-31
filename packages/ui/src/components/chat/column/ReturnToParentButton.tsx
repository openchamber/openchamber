import React from 'react';
import { useParentSessionBack } from '@/hooks/useParentSessionBack';
import { usePhoneLayout } from '@/hooks/usePhoneLayout';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/icon/Icon';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useParentSession } from '@/sync/sync-context';
import { useI18n } from '@/lib/i18n';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { cn } from '@/lib/utils';
import { focusComposerSlot } from '../composer/state/activityRow';
import { usePromptSession } from './useColumnPromptReadOnly';
import { useShownSession } from './useShownSession';
import { CHAT_STRIP_BUTTON_CLASS, chatStripClass } from './chatStrip';

const keepFocusOfLeavingRow = (node: HTMLButtonElement | null) => () => {
    if (!node?.contains(document.activeElement)) return;
    const column = node.closest('[data-composer-bound]');
    queueMicrotask(() => focusComposerSlot(column?.querySelector<HTMLElement>('[data-composer-slot]')));
};

export const ReturnToParentButton: React.FC<{
    sessionId: string | null;
    directory: string | undefined;
    pinned: boolean;
    hidden: boolean;
    openSession: (sessionId: string, directory: string | null) => void;
    registerParentSessionBack?: (handler: (() => void) | null) => void;
}> = ({ sessionId: columnSessionId, directory: columnDirectory, pinned, hidden, openSession, registerParentSessionBack }) => {
    const { t } = useI18n();
    const phone = usePhoneLayout();
    const onPhone = phone && !pinned;
    const shown = useShownSession();
    const early = onPhone && shown.early;
    const sessionId = early ? shown.session.sessionId : columnSessionId;
    const directory = early ? shown.session.directory ?? undefined : columnDirectory;
    const parentSession = useParentSession(sessionId, directory);
    const handleReturnToParentSession = useParentSessionBack(parentSession, hidden, openSession, registerParentSessionBack);

    const parentID = usePromptSession(onPhone ? sessionId : null, directory)?.parentID;
    const listPending = useGlobalSessionsStore((state) => !state.hasLoaded && state.status !== 'error');
    const parentComing = onPhone && !parentSession && Boolean(parentID) && listPending;

    if ((!parentSession && !parentComing) || hidden) return null;
    const title = parentSession?.title?.trim();
    const description = title
        ? t('chat.container.returnToParent.titleNamed', { title })
        : t('chat.container.returnToParent.title');
    if (onPhone) {
        return (
            <button
                type="button"
                ref={keepFocusOfLeavingRow}
                data-chat-strip=""
                data-parent-row=""
                disabled={parentComing}
                onClick={handleReturnToParentSession}
                aria-label={description}
                className={cn(CHAT_STRIP_BUTTON_CLASS, chatStripClass(true), 'oc-header-row w-full justify-start gap-1 border-b border-edge text-start')}
            >
                <span className="flex w-[var(--oc-mobile-header-button)] shrink-0 justify-center"><Icon name="arrow-left" className="size-4" aria-hidden="true" /></span>
                <span dir="auto" className="mx-2 min-w-0 flex-1 truncate text-[length:var(--text-meta)] oc-ui-start-align">
                    {title || t('chat.container.returnToParent.label')}
                </span>
            </button>
        );
    }
    return (
        <Tooltip>
            <TooltipTrigger asChild>
                <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={handleReturnToParentSession}
                    className="absolute inset-s-3 top-3 z-20 !font-normal bg-[var(--surface-background)]/95"
                    aria-label={t('chat.container.returnToParent.aria')}
                >
                    <Icon name="arrow-left" className="h-4 w-4" />
                    {t('chat.container.returnToParent.label')}
                </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom" sideOffset={6}>{description}</TooltipContent>
        </Tooltip>
    );
};

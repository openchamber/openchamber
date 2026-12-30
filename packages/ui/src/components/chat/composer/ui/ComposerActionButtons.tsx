
import React from 'react';
import { useChatActionUnavailable } from '@/components/connection/connectionRecovery';

import { Icon } from '@/components/icon/Icon';
import { StopIcon } from '@/components/icons/StopIcon';
import { isVSCodeRuntime } from '@/lib/desktop';
import { useI18n } from '@/lib/i18n';
import { swallowRepeatTap, swallowTapsAfterLeaving } from '@/lib/swallowRepeatTap';
import { cn } from '@/lib/utils';
import { useMessageQueueStore } from '@/stores/messageQueueStore';
import { useUIStore } from '@/stores/useUIStore';
import { formatShortcutForDisplay, getEffectiveShortcutCombo } from '@/lib/shortcuts';
import { TooltipLabelWithShortcut } from '@/components/ui/action-toolbar';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

export const mobileSendTarget = 'relative justify-end after:absolute after:-inset-s-1 after:-inset-e-3 after:top-1/2 after:-mt-6 after:h-[45px]';

type AlternateSendButtonProps = {
    buttonClass: string;
    iconSizeClass: string;
    disabled?: boolean;
    onSend: () => void;
};

export function AlternateSendButton({ buttonClass, iconSizeClass, disabled = false, onSend }: AlternateSendButtonProps) {
    const { t } = useI18n();
    const steers = useMessageQueueStore((state) => state.followUpBehavior) === 'queue';
    return (
        <button
            ref={swallowTapsAfterLeaving}
            type="button"
            disabled={disabled}
            onClick={(event) => {
                swallowRepeatTap(event);
                onSend();
            }}
            className={cn(buttonClass, 'composer-alternate-send ms-[max(var(--spacing-2),calc(12px-var(--spacing-1)))]')}
            aria-label={t(steers ? 'chat.chatInput.actions.sendNowAria' : 'chat.chatInput.actions.queueMessageAria')}
        >
            <span className="oc-action-disc size-7" data-idle="">
                <Icon name={steers ? 'arrow-up' : 'time'} className={cn(iconSizeClass, !disabled && 'text-foreground')} />
            </span>
        </button>
    );
}

type ComposerActionButtonsProps = {
    isMobile: boolean;
    footerIconButtonClass: string;
    sendIconSizeClass: string;
    stopIconSizeClass: string;
    canSend: boolean;
    canAbort: boolean;
    canQueueFollowUp: boolean;
    hasContent: boolean;
    currentSessionId: string | null;
    newSessionDraftOpen: boolean;
    onPrimaryAction: () => void;
    onAlternateAction?: () => void;
    onAbort: () => void;
    sendLabel?: string;
    escapeStops?: boolean;
};

export const ComposerActionButtons = React.memo(function ComposerActionButtons(props: ComposerActionButtonsProps) {
    const {
        isMobile,
        footerIconButtonClass,
        sendIconSizeClass,
        stopIconSizeClass,
        canSend,
        canAbort,
        canQueueFollowUp,
        hasContent,
        currentSessionId,
        newSessionDraftOpen,
        onPrimaryAction,
        onAlternateAction,
        onAbort,
        sendLabel,
        escapeStops = false,
    } = props;
    const { t } = useI18n();
    const offline = useChatActionUnavailable();
    const shortcutOverrides = useUIStore((state) => state.shortcutOverrides);
    const queuesFollowUp = useMessageQueueStore((state) => state.followUpBehavior) === 'queue';
    const escapeKey = escapeStops ? formatShortcutForDisplay(getEffectiveShortcutCombo('abort_run', shortcutOverrides), '') : '';
    const abortShortcut = escapeKey ? `${escapeKey} ${escapeKey}` : undefined;

    const discSized = !isMobile && !isVSCodeRuntime();
    const actionSlotClass = cn(footerIconButtonClass, 'oc-control-focus-outside rounded-full', discSized && 'h-7 w-7', isMobile && 'justify-end');
    const discClass = cn('oc-action-disc', isMobile ? 'size-7' : 'size-full');
    const stopText = t(offline ? 'connection.unavailable.reconnectToStop' : 'chat.chatInput.actions.stopGeneratingAria');

    if (canAbort && !hasContent) {
        return (
            <>
            {offline ? <span className="typography-meta text-muted-foreground">{t('connection.unavailable.reconnectToStop')}</span> : null}
            <Tooltip>
            <TooltipTrigger asChild>
            <button
                type="button"
                disabled={offline}
                onClick={onAbort}
                className={actionSlotClass}
                aria-label={stopText}
            >
                <span className={discClass} data-idle="">
                    <StopIcon className={cn(stopIconSizeClass, 'text-[var(--status-error)]')} />
                </span>
            </button>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={8}><TooltipLabelWithShortcut label={stopText} shortcut={abortShortcut} /></TooltipContent>
            </Tooltip>
            </>
        );
    }

    const followUp = canAbort;
    const sendEnabled = !offline && canSend && Boolean(currentSessionId || (!followUp && newSessionDraftOpen));
    const sendText = offline ? t('connection.unavailable.reconnectToSend') : followUp
        ? t(queuesFollowUp ? 'chat.chatInput.actions.queueMessageAria' : 'chat.chatInput.actions.sendMessageAria')
        : sendLabel ?? t('chat.chatInput.actions.sendMessageAria');
    const sendButton = (
        <button
            type={isMobile || followUp ? 'button' : 'submit'}
            disabled={!sendEnabled}
            onClick={(event) => {
                if (!isMobile && !followUp) {
                    return;
                }

                event.preventDefault();
                if (isMobile) swallowRepeatTap(event);
                onPrimaryAction();
            }}
            className={cn(actionSlotClass, isMobile && mobileSendTarget)}
            aria-label={sendText}
        >
            <span className={discClass} data-idle={sendEnabled ? undefined : ''}>
                <Icon name={!offline && canQueueFollowUp && queuesFollowUp ? 'time' : 'arrow-up'} className={cn(sendIconSizeClass)} />
            </span>
        </button>
    );

    const visibleStop = followUp && !escapeStops ? (
        <Tooltip>
            <TooltipTrigger asChild>
                <button
                    type="button"
                    disabled={offline}
                    onClick={onAbort}
                    className={footerIconButtonClass}
                    aria-label={stopText}
                >
                    <StopIcon className={cn(stopIconSizeClass, 'text-[var(--status-error)]')} />
                </button>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={8}>{stopText}</TooltipContent>
        </Tooltip>
    ) : null;

    const sendReason = offline ? <span className="typography-meta text-muted-foreground">{sendText}</span> : null;
    if (isMobile) {
        const alternateSend = onAlternateAction && !offline ? (
            <AlternateSendButton buttonClass={footerIconButtonClass} iconSizeClass={sendIconSizeClass} disabled={!sendEnabled} onSend={onAlternateAction} />
        ) : null;
        return <>{sendReason}{visibleStop}{alternateSend}{sendButton}</>;
    }
    const sendWithTooltip = (
        <Tooltip>
            <TooltipTrigger asChild>
                <span className="inline-flex">{sendButton}</span>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={8}>
                {followUp && abortShortcut ? (
                    <span className="inline-flex items-center gap-1.5">
                        {sendText}
                        <span aria-hidden="true" className="text-muted-foreground">·</span>
                        <TooltipLabelWithShortcut label={t('chat.chatInput.actions.stopGeneratingAria')} shortcut={abortShortcut} />
                    </span>
                ) : sendText}
            </TooltipContent>
        </Tooltip>
    );
    return <>{sendReason}{visibleStop}{sendWithTooltip}</>;
}, (prev, next) => (
    prev.isMobile === next.isMobile
    && prev.footerIconButtonClass === next.footerIconButtonClass
    && prev.sendIconSizeClass === next.sendIconSizeClass
    && prev.stopIconSizeClass === next.stopIconSizeClass
    && prev.canSend === next.canSend
    && prev.canAbort === next.canAbort
    && prev.canQueueFollowUp === next.canQueueFollowUp
    && prev.hasContent === next.hasContent
    && prev.currentSessionId === next.currentSessionId
    && prev.newSessionDraftOpen === next.newSessionDraftOpen
    && prev.onPrimaryAction === next.onPrimaryAction
    && prev.onAlternateAction === next.onAlternateAction
    && prev.onAbort === next.onAbort
    && prev.sendLabel === next.sendLabel
    && prev.escapeStops === next.escapeStops
));

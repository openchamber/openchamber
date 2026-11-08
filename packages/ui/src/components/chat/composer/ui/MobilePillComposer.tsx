/**
 * The collapsed mobile composer.
 *
 * With the keyboard down the composer is a pill: attachments, a one-line
 * preview of the draft, and a mic. Tapping anywhere in it expands the real
 * composer and raises the keyboard in the same gesture — which is why the
 * expand handler must run synchronously from the tap rather than from an
 * effect.
 *
 * With content, the inner end slot sends while the session is idle. While it
 * is running, abort keeps that slot and a follow-up action appears just before
 * it, inside the pill: it queues or steers as Enter does under the follow-up
 * setting.
 */

import React, { useState } from 'react';
import type { SourceControlProvider } from '@/lib/api/types';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/icon/Icon';
import { StopIcon } from '@/components/icons/StopIcon';
import { useI18n } from '@/lib/i18n';
import { useUIStore } from '@/stores/useUIStore';
import { formatShortcutForDisplay, getEffectiveShortcutCombo } from '@/lib/shortcuts';
import { TooltipLabelWithShortcut } from '@/components/ui/action-toolbar';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { useConfigStore } from '@/stores/useConfigStore';
import { useMessageQueueStore } from '@/stores/messageQueueStore';
import { isVSCodeRuntime } from '@/lib/desktop';
import { isDictationCaptureSupported } from '@/lib/dictation/use-dictation-audio-source';
import { ComposerAttachmentControls, type ComposerTrackerPicker } from './ComposerAttachmentControls';
import { resolveComposerRadius } from '../state/composerRadius';

export interface MobilePillComposerProps {
    message: string;
    sessionId: string | null;
    newSessionDraftOpen: boolean;
    hasContent: boolean;
    isVSCode: boolean;
    canAbort: boolean;
    footerIconButtonClass: string;
    iconSizeClass: string;
    sendIconSizeClass: string;
    stopIconSizeClass: string;
    /** The composer's top rows (goal, queue, hints, suggested follow-up), inside the pill. */
    topRow?: React.ReactNode;
    /** Attached files, shown inside the pill above the draft line. */
    attachments?: React.ReactNode;
    /** Rendered as the pill's own last row (mobile model/agent controls). */
    bottomRow?: React.ReactNode;
    onExpand: () => void;
    onPrimaryAction: () => void;
    onPickLocalFiles: () => void;
    onOpenGitHubPicker: () => void;
    /** The host the project's issues and change requests come from. */
    repositoryProvider?: SourceControlProvider | null;
    trackerPickers?: readonly ComposerTrackerPicker[];
    onOpenAttachSheet: () => void;
    onStartDictation: () => void;
    onAbort: () => void;
}

export function MobilePillComposer(props: MobilePillComposerProps) {
    const { t } = useI18n();
    const shortcutOverrides = useUIStore((state) => state.shortcutOverrides);
    const {
        message,
        sessionId: currentSessionId,
        newSessionDraftOpen,
        hasContent,
        isVSCode,
        canAbort,
        footerIconButtonClass,
        iconSizeClass,
        sendIconSizeClass,
        stopIconSizeClass,
        topRow,
        attachments,
        bottomRow,
        onExpand,
        onPrimaryAction,
        onPickLocalFiles,
        onOpenGitHubPicker,
        repositoryProvider,
        trackerPickers,
        onOpenAttachSheet,
        onStartDictation,
        onAbort,
    } = props;
    const canPrimaryAction = hasContent && Boolean(currentSessionId || newSessionDraftOpen);
    const showFollowUpAction = canPrimaryAction && canAbort;
    const queuesFollowUp = useMessageQueueStore((state) => state.followUpBehavior) === 'queue';
    const followUpLabel = t(queuesFollowUp ? 'chat.chatInput.actions.queueMessageAria' : 'chat.chatInput.actions.sendMessageAria');
    const dictationEnabled = useConfigStore((state) => state.dictationEnabled);
    const [dictationSupported] = useState(() => !isVSCodeRuntime() && isDictationCaptureSupported());
    const showDictation = dictationEnabled && dictationSupported;

    // Match the expanded mobile composer radius so theme overrides apply in both states.
    const pillRadius = topRow || bottomRow ? resolveComposerRadius(true) : null;

    return (
        <div className="flex flex-col">
            <div
                className={cn(
                    'flex min-w-0 flex-col',
                    !pillRadius && 'rounded-full',
                )}
                style={pillRadius ? { borderRadius: pillRadius } : undefined}
            >
            <div
                data-mobile-composer-pill="true"
                // The morph measures and animates this box (see mobileComposerMorph).
                data-composer-box="true"
                className={cn(
                    // Lit like the desktop composer box: top edge, hairline,
                    // shadow and, in dark themes, the faint sheen.
                    'oc-surface-floating oc-glass-floating oc-composer-sheen flex min-w-0 flex-col',
                    !pillRadius && 'rounded-full',
                )}
                style={pillRadius ? { borderRadius: pillRadius } : undefined}
            >
            {topRow}
            {attachments}
            {/* ps-1 puts the attach icon at the same inset the expanded
                footer gives it, and h-12 is the expanded footer's height
                (its buttons sit on the mobile 36px touch floor), so the icons
                do not shift across the swap. */}
            <div className="flex h-12 min-w-0 items-center gap-x-0.5 ps-1 pe-1">
                <ComposerAttachmentControls
                    isVSCode={isVSCode}
                    footerIconButtonClass={footerIconButtonClass}
                    iconSizeClass={iconSizeClass}
                    handlePickLocalFiles={onPickLocalFiles}
                    openGitHubPicker={onOpenGitHubPicker}
                    repositoryProvider={repositoryProvider}
                    trackerPickers={trackerPickers}
                    onOpenMobileSheet={onOpenAttachSheet}
                />
                <button
                    type="button"
                    // The morph moves the editor block to and from this line.
                    data-composer-morph-prompt="true"
                    className="flex h-full min-w-0 flex-1 cursor-text items-center px-1.5 text-start"
                    onClick={onExpand}
                >
                    <span
                        className={cn(
                            'truncate typography-ui-label',
                            message.trim() ? 'text-foreground' : 'text-muted-foreground/40',
                        )}
                    >
                        {message.trim()
                            ? message
                            : currentSessionId || newSessionDraftOpen
                                ? t('chat.chatInput.placeholder.chatCompact')
                                : t('chat.chatInput.placeholder.selectSession')}
                    </span>
                </button>
                {showDictation ? (
                    <Tooltip>
                    <TooltipTrigger asChild>
                    <button
                        type="button"
                        className={footerIconButtonClass}
                        // Starts recording in place; the composer morphs into the
                        // voice variant once dictation actually goes live.
                        onClick={onStartDictation}
                        aria-label={t('chat.dictation.start')}
                    >
                        <Icon name="mic" className={cn(iconSizeClass, 'text-current')} />
                    </button>
                    </TooltipTrigger>
                    <TooltipContent side="top"><TooltipLabelWithShortcut label={t('chat.dictation.start')} shortcut={formatShortcutForDisplay(getEffectiveShortcutCombo('toggle_dictation', shortcutOverrides), '')} /></TooltipContent>
                    </Tooltip>
                ) : null}
                {/* While a turn runs, a draft queues or steers as the setting
                    says: the same icon and label the expanded composer uses. */}
                {showFollowUpAction ? (
                    <button
                        type="button"
                        className={cn(footerIconButtonClass, 'text-primary hover:text-primary')}
                        onClick={onPrimaryAction}
                        title={followUpLabel}
                        aria-label={followUpLabel}
                    >
                        <Icon name="send-plane-2" className={cn(sendIconSizeClass, queuesFollowUp && '-rotate-90 rtl:rotate-90')} />
                    </button>
                ) : null}
                {/* Same visibility rule as the full composer's stop control:
                    while a turn is running the stop button takes the mic's
                    end slot and the mic shifts one slot left. Instant swap —
                    no shape animation (WKWebView). */}
                {canAbort ? (
                    <button
                        type="button"
                        className={cn(footerIconButtonClass, 'text-[var(--status-error)] hover:text-[var(--status-error)]')}
                        // The pill shows only while the keyboard is down — the
                        // tap must abort in place, never focus/expand the
                        // composer or raise the keyboard.
                        onMouseDown={(event) => event.preventDefault()}
                        onPointerDownCapture={(event) => {
                            if (event.pointerType === 'touch') {
                                event.preventDefault();
                            }
                        }}
                        onClick={(event) => {
                            event.stopPropagation();
                            onAbort();
                        }}
                        title={t('chat.chatInput.actions.stopGeneratingAria')}
                        aria-label={t('chat.chatInput.actions.stopGeneratingAria')}
                    >
                        <StopIcon className={cn(stopIconSizeClass)} />
                    </button>
                ) : canPrimaryAction ? (
                    <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="text-primary hover:text-primary"
                        onClick={onPrimaryAction}
                        title={t('chat.chatInput.actions.sendMessageAria')}
                        aria-label={t('chat.chatInput.actions.sendMessageAria')}
                    >
                        <Icon name="send-plane-2" className={cn(sendIconSizeClass)} />
                    </Button>
                ) : null}
            </div>
            {bottomRow}
            </div>
            </div>
        </div>
    );
}

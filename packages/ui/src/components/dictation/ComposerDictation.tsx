import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { useI18n } from '@/lib/i18n';
import { useThemeSystem } from '@/contexts/useThemeSystem';
import { cn } from '@/lib/utils';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { useDictation } from '@/hooks/useDictation';
import { ConversationContext } from './ConversationContext';
import { VoiceDestination } from '@/components/chat/column/BackgroundConversation';
import { useComposerRecordingPublication } from '@/hooks/useComposerRecordingPublication';
import { ComposerPromptReadOnlyContext, ComposerUnderMessageSelectionContext } from '@/lib/dictation/composerRecording';
import { useWaitingBlink } from '@/hooks/useDurationTicker';
import { DictationWaveform } from '@/components/dictation/DictationWaveform';
import { isDictationCaptureSupported } from '@/lib/dictation/use-dictation-audio-source';
import { isVSCodeRuntime } from '@/lib/desktop';
import { useConfigStore } from '@/stores/useConfigStore';
import { useUIStore } from '@/stores/useUIStore';
import { formatShortcutForDisplay, getEffectiveShortcutCombo } from '@/lib/shortcuts';
import { TooltipLabelWithShortcut } from '@/components/ui/action-toolbar';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import { Spinner } from '@/components/ui/spinner';

let recordingOwner: HTMLSpanElement | null = null;

interface ComposerDictationProps {
    radius?: number | string;
    isMobile: boolean;
    footerIconButtonClass: string;
    footerPaddingClass: string;
    iconSizeClass: string;
    sendIconSizeClass: string;
    onInsert: (text: string) => void;
    onInsertAndSend: (text: string) => void;
    onStart?: () => void;
    onSendStart?: () => void;
    onActiveChange?: (active: boolean) => void;
    onContentHeightChange?: (height: number | null) => void;
    renderTrigger?: boolean;
}

const formatDuration = (seconds: number): string => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${String(secs).padStart(2, '0')}`;
};

const useModelDownloadProgress = (active: boolean): number | null => {
    const sttLocalModel = useConfigStore((state) => state.sttLocalModel);
    const [percent, setPercent] = React.useState<number | null>(null);

    React.useEffect(() => {
        if (!active) {
            setPercent(null);
            return;
        }
        let cancelled = false;
        const poll = async () => {
            try {
                const response = await runtimeFetch('/api/dictation/status', {
                    query: { provider: 'local', localModel: sttLocalModel },
                });
                if (!response.ok || cancelled) {
                    return;
                }
                const data = await response.json();
                const modelId = data?.activeModel ?? sttLocalModel;
                const model = Array.isArray(data?.models)
                    ? data.models.find((m: { id: string }) => m.id === modelId)
                    : null;
                if (!cancelled) {
                    setPercent(typeof model?.downloadProgress === 'number' ? model.downloadProgress : null);
                }
            } catch {
                // Display-only; keep the previous value.
            }
        };
        void poll();
        const interval = setInterval(() => {
            void poll();
        }, 2000);
        return () => {
            cancelled = true;
            clearInterval(interval);
        };
    }, [active, sttLocalModel]);

    return active ? percent : null;
};

export const ComposerDictation: React.FC<ComposerDictationProps> = ({
    radius,
    isMobile,
    footerIconButtonClass,
    footerPaddingClass,
    iconSizeClass,
    sendIconSizeClass,
    onInsert,
    onInsertAndSend,
    onStart,
    onSendStart,
    onActiveChange,
    onContentHeightChange,
    renderTrigger = true,
}) => {
    const { t } = useI18n();
    const { currentTheme } = useThemeSystem();
    const dictationEnabled = useConfigStore((state) => state.dictationEnabled);
    const dictationAutoSend = useConfigStore((state) => state.dictationAutoSend);
    const promptReadOnly = React.useContext(ComposerPromptReadOnlyContext);
    const selectingMessages = React.useContext(ComposerUnderMessageSelectionContext);
    const keyConfirmAction = dictationAutoSend && !promptReadOnly && !selectingMessages ? 'send' : 'insert';
    const shortcutOverrides = useUIStore((state) => state.shortcutOverrides);
    const dictationShortcut = formatShortcutForDisplay(getEffectiveShortcutCombo('toggle_dictation', shortcutOverrides), '');
    const [supported] = React.useState(() => !isVSCodeRuntime() && isDictationCaptureSupported());

    const pendingActionRef = React.useRef<'insert' | 'send' | null>(null);
    const composerMarkerRef = React.useRef<HTMLSpanElement | null>(null);
    const onInsertRef = React.useRef(onInsert);
    const onInsertAndSendRef = React.useRef(onInsertAndSend);
    React.useEffect(() => {
        onInsertRef.current = onInsert;
        onInsertAndSendRef.current = onInsertAndSend;
    }, [onInsert, onInsertAndSend]);

    const dictation = useDictation({
        onTranscript: (text) => {
            const action = pendingActionRef.current;
            pendingActionRef.current = null;
            if (action === 'send') {
                onInsertAndSendRef.current(text);
            } else {
                onInsertRef.current(text);
            }
        },
    });

    const voice = React.useContext(ConversationContext);
    const {
        status: dictationStatus,
        partialTranscript,
        subscribeLevel: dictationLevel,
        duration: dictationDuration,
        error,
        errorReason,
        startDictation,
        confirmDictation,
        cancelDictation: cancelRecording,
        retryFailedDictation,
        acceptPartialTranscript,
        discardFailedDictation,
    } = dictation;
    const status = voice.phase === 'finishing' ? 'uploading' : voice.phase === 'draftFailed' ? 'failed'
        : voice.phase ? 'recording' : dictationStatus;
    const duration = voice.phase ? voice.duration : dictationDuration;
    const subscribeLevel = voice.instance?.subscribeLevel ?? dictationLevel;
    const conversation = voice.instance;
    const cancelDictation = React.useCallback(() => conversation ? conversation.end() : cancelRecording(), [conversation, cancelRecording]);
    const micLive = !voice.phase || (voice.running && !voice.muted);
    const recordingBlink = useWaitingBlink(status === 'recording' && micLive);

    const shown = supported && (dictationEnabled || status !== 'idle');
    const isModelDownloading = status === 'recording' && errorReason === 'model_download_in_progress';
    const downloadPercent = useModelDownloadProgress(isModelDownloading);

    const statusRef = React.useRef(status);
    React.useLayoutEffect(() => {
        statusRef.current = status;
        if (status === 'idle' && recordingOwner === composerMarkerRef.current) {
            recordingOwner = null;
        }
    });

    const { allowed: conversationAllowed, start: startConversation, preferred } = voice;
    const startRecording = React.useCallback(() => {
        if (!supported || !dictationEnabled || recordingOwner || statusRef.current !== 'idle') return;
        recordingOwner = composerMarkerRef.current;
        if (conversationAllowed && preferred()) startConversation();
        else void startDictation();
    }, [supported, dictationEnabled, startDictation, conversationAllowed, startConversation, preferred]);

    const onStartRef = React.useRef(onStart);
    React.useEffect(() => {
        onStartRef.current = onStart;
    }, [onStart]);
    const onSendStartRef = React.useRef(onSendStart);
    React.useEffect(() => {
        onSendStartRef.current = onSendStart;
    }, [onSendStart]);

    const confirmWith = React.useCallback((action: 'insert' | 'send') => {
        if (conversation) return conversation.finish();
        void confirmDictation(() => {
            pendingActionRef.current = action;
            if (action === 'send') {
                onSendStartRef.current?.();
            }
        });
    }, [confirmDictation, conversation]);

    const wasIdleRef = React.useRef(true);
    React.useLayoutEffect(() => {
        const idle = status === 'idle';
        if (wasIdleRef.current && !idle) {
            onStartRef.current?.();
        }
        wasIdleRef.current = idle;
    }, [status]);

    React.useLayoutEffect(() => {
        onActiveChange?.(status !== 'idle');
    }, [status, onActiveChange]);

    React.useEffect(() => {
        if (!shown) return;
        const marker = composerMarkerRef.current;
        const onToggle = (event: Event) => {
            const detail = (event as CustomEvent<{ composer?: HTMLFormElement; startOnly?: boolean }>).detail;
            const requestedForm = detail?.composer;
            if (requestedForm && (!marker || !requestedForm.contains(marker))) return;
            const targetForm = requestedForm
                ?? document.activeElement?.closest('form')
                ?? Array.from(document.querySelectorAll('[data-composer-dictation]'))
                    .find((element) => !element.closest('[data-chat-column="pinned"]'))?.closest('form');
            if (recordingOwner ? recordingOwner !== marker : !marker || !targetForm?.contains(marker)) return;
            event.stopImmediatePropagation();
            if (statusRef.current === 'idle') {
                startRecording();
            } else if (statusRef.current === 'recording' && !detail?.startOnly) {
                confirmWith(keyConfirmAction);
            }
        };
        window.addEventListener('openchamber:dictation-toggle', onToggle);
        return () => window.removeEventListener('openchamber:dictation-toggle', onToggle);
    }, [shown, startRecording, confirmWith, keyConfirmAction]);

    React.useEffect(() => {
        const marker = composerMarkerRef.current;
        return () => {
            if (recordingOwner === marker) recordingOwner = null;
        };
    }, [shown]);

    React.useEffect(() => {
        if ((status !== 'recording' && status !== 'starting') || selectingMessages) {
            return;
        }
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.isComposing || !composerMarkerRef.current || recordingOwner !== composerMarkerRef.current) {
                return;
            }
            if (status === 'recording' && event.key === 'Enter' && !event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey) {
                event.preventDefault();
                event.stopImmediatePropagation();
                confirmWith(keyConfirmAction);
                return;
            }
            if (event.key === 'Escape') {
                event.preventDefault();
                event.stopImmediatePropagation();
                void cancelDictation();
            }
        };
        window.addEventListener('keydown', onKeyDown, { capture: true });
        return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
    }, [status, selectingMessages, confirmWith, cancelDictation, keyConfirmAction]);

    const overlayRef = React.useRef<HTMLDivElement | null>(null);
    const transcriptAreaRef = React.useRef<HTMLDivElement | null>(null);
    const transcriptContentRef = React.useRef<HTMLDivElement | null>(null);
    const [footerHeight, setFooterHeight] = React.useState<number | null>(null);
    const isActiveStatus = status !== 'idle';
    const hasSalvageText = status === 'failed' && Boolean(partialTranscript.trim());

    const onContentHeightChangeRef = React.useRef(onContentHeightChange);
    React.useEffect(() => {
        onContentHeightChangeRef.current = onContentHeightChange;
    }, [onContentHeightChange]);
    const hasReportedHeightRef = React.useRef(false);
    React.useLayoutEffect(() => {
        if (!hasSalvageText) {
            if (hasReportedHeightRef.current) {
                hasReportedHeightRef.current = false;
                onContentHeightChangeRef.current?.(null);
            }
            return;
        }
        const area = transcriptAreaRef.current;
        const content = transcriptContentRef.current;
        if (!area || !content) return;
        const firstReport = !hasReportedHeightRef.current;
        let followEnd = firstReport
            || area.scrollHeight - area.scrollTop - area.clientHeight <= 24;
        const trackScroll = () => {
            followEnd = area.scrollHeight - area.scrollTop - area.clientHeight <= 24;
        };
        area.addEventListener('scroll', trackScroll, { passive: true });
        const reportHeight = () => {
            const style = window.getComputedStyle(area);
            const padding = (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0);
            hasReportedHeightRef.current = true;
            onContentHeightChangeRef.current?.(content.offsetHeight + padding);
            if (followEnd) {
                area.scrollTop = area.scrollHeight;
            }
        };
        reportHeight();
        const initialFollowFrame = firstReport ? window.requestAnimationFrame(() => {
            area.scrollTop = area.scrollHeight;
            followEnd = true;
        }) : null;
        const cleanupScroll = () => {
            area.removeEventListener('scroll', trackScroll);
            if (initialFollowFrame !== null) window.cancelAnimationFrame(initialFollowFrame);
        };
        if (!window.ResizeObserver) return cleanupScroll;
        const observer = new window.ResizeObserver(reportHeight);
        observer.observe(content);
        observer.observe(area);
        return () => {
            observer.disconnect();
            cleanupScroll();
        };
    }, [hasSalvageText, partialTranscript]);
    const retry = () => {
        if (conversation) return conversation.retryDraft();
        pendingActionRef.current = 'insert';
        void retryFailedDictation();
    };
    const discard = conversation?.end ?? discardFailedDictation;
    useComposerRecordingPublication({ status, duration, error, errorReason, partialTranscript }, {
        finish: () => confirmWith('insert'),
        cancel: () => { void cancelDictation(); },
        retry,
        discard,
        acceptPartial: () => {
            pendingActionRef.current = 'insert';
            acceptPartialTranscript();
        },
        subscribeLevel,
    });

    React.useEffect(() => () => {
        if (hasReportedHeightRef.current) {
            hasReportedHeightRef.current = false;
            onContentHeightChangeRef.current?.(null);
        }
    }, []);
    React.useLayoutEffect(() => {
        if (!isActiveStatus) {
            return;
        }
        const realFooter = overlayRef.current?.closest<HTMLElement>('[data-chat-input-footer="true"]');
        if (realFooter && realFooter.offsetHeight > 0) {
            setFooterHeight(realFooter.offsetHeight);
        }
    }, [isActiveStatus]);

    if (!shown) {
        return null;
    }

    const isActive = status !== 'idle';

    const placeholderText = (() => {
        if (status === 'failed') {
            return '';
        }
        if (status === 'starting') {
            return t('voice.chat.starting');
        }
        if (status === 'uploading') {
            return t('chat.dictation.processing');
        }
        if (isModelDownloading) {
            return downloadPercent !== null
                ? t('chat.dictation.downloadingModelProgress', { percent: String(downloadPercent) })
                : t('chat.dictation.downloadingModel');
        }
        return t('chat.dictation.listening');
    })();

    const keepKeyboardFocusProps = {
        onMouseDown: (event: React.MouseEvent) => event.preventDefault(),
        onPointerDownCapture: (event: React.PointerEvent) => {
            if (event.pointerType === 'touch') {
                event.preventDefault();
            }
        },
    } as const;

    return (
        <>
            <span ref={composerMarkerRef} data-composer-dictation hidden />
            {renderTrigger ? (
                <Tooltip>
                <TooltipTrigger asChild>
                <button
                    type="button"
                    {...keepKeyboardFocusProps}
                    className={footerIconButtonClass}
                    onClick={startRecording}
                    disabled={isActive}
                    aria-label={t('chat.dictation.start')}
                >
                    <Icon name="mic" className={cn(iconSizeClass, 'text-current')} />
                </button>
                </TooltipTrigger>
                <TooltipContent side="top" sideOffset={8}><TooltipLabelWithShortcut label={t('chat.dictation.start')} shortcut={dictationShortcut} /></TooltipContent>
                </Tooltip>
            ) : null}
            {isActive ? (
                <div
                    ref={overlayRef}
                    className={cn(
                        'oc-dictation-overlay absolute inset-0 z-50 flex flex-col overflow-x-hidden overflow-y-hidden',
                        isMobile && 'oc-composer-surface oc-glass-floating oc-composer-sheen',
                        isMobile && 'oc-composer-morph-content-fade',
                    )}
                    style={{ borderRadius: radius }}
                    role="dialog"
                    aria-label={voice.phase ? t('voice.chat.mode') : t('chat.dictation.overlayAria')}
                >
                    {isMobile ? (
                        <div aria-hidden="true" data-dictation-glass="true" className="oc-surface-floating pointer-events-none absolute inset-0 -z-10" />
                    ) : null}
                    <ScrollableOverlay
                        ref={transcriptAreaRef}
                        outerClassName="flex-1 min-h-0"
                        className={cn(
                            isMobile ? 'px-3' : 'px-3.5',
                            voice.detached ? 'pt-2 pb-1' : isMobile ? 'pt-3.5 pb-2.5' : 'pt-3.5 pb-2',
                        )}
                        disableHorizontal
                    >
                        <div ref={transcriptContentRef}>
                            {voice.detached && conversation?.target.sessionId && (
                                <VoiceDestination conversation={conversation} sessionId={conversation.target.sessionId} isMobile={isMobile} />
                            )}
                            {status === 'recording' && (voice.allowed || conversation) ? (
                                <div className={cn('flex min-w-0 items-center gap-2', voice.detached ? 'typography-meta' : 'typography-ui-label')}>
                                    <span role="status" className="min-w-0 flex-1 truncate text-muted-foreground">
                                        {voice.phase ? t(voice.muted && (voice.phase === 'listening' || voice.phase === 'speaking') ? 'voice.chat.muted'
                                            : voice.phase === 'transcribing' ? 'chat.dictation.processing'
                                            : voice.phase === 'starting' ? 'voice.chat.starting'
                                            : voice.phase === 'speaking' ? 'voice.chat.speaking'
                                            : voice.phase === 'reading' ? 'voice.chat.reading'
                                            : voice.phase === 'working' ? 'voice.chat.working'
                                            : voice.phase === 'failed' ? 'voice.chat.failed'
                                            : voice.phase === 'paused' ? 'voice.chat.paused' : 'voice.chat.listening') : placeholderText}
                                    </span>
                                    {conversation?.target.sessionId && voice.phase === 'working' ? (
                                        <button type="button" {...keepKeyboardFocusProps} className="oc-control-focus shrink-0 rounded-sm text-[var(--status-error-text)] outline-none"
                                            onClick={() => conversation.stopAgent()}>
                                            {t('voice.chat.stop')}
                                        </button>
                                    ) : voice.allowed && !voice.detached ? (
                                        <button type="button" {...keepKeyboardFocusProps} className="oc-control-focus shrink-0 rounded-sm text-[var(--oc-text-intermediate)] outline-none hover:text-foreground"
                                            onClick={() => {
                                                if (conversation) {
                                                    conversation.switchToDictation();
                                                    void startDictation();
                                                } else voice.start(dictation.takeRecording);
                                            }}>
                                            {conversation ? t('chat.dictation.overlayAria') : t('voice.chat.mode')}
                                        </button>
                                    ) : null}
                                </div>
                            ) : status === 'failed' && partialTranscript ? (
                                <p className="typography-markdown whitespace-pre-wrap" style={{ color: currentTheme.colors.surface.foreground }}>
                                    {partialTranscript}
                                </p>
                            ) : (
                                <p className="typography-markdown" style={{ color: currentTheme.colors.surface.mutedForeground }}>
                                    {placeholderText}
                                </p>
                            )}
                            {status === 'failed' ? (
                                <p className="typography-meta mt-1 text-[var(--status-error-text)]">
                                    {error || t('chat.dictation.failed')}
                                </p>
                            ) : null}
                            {status === 'recording' && error && !isModelDownloading ? (
                                <p className="typography-meta mt-1 text-[var(--status-warning-text)]">
                                    {error}
                                </p>
                            ) : null}
                        </div>
                    </ScrollableOverlay>
                    <div
                        className={cn('flex flex-shrink-0 items-center gap-x-3', footerPaddingClass)}
                        style={footerHeight ? { height: footerHeight } : undefined}
                    >
                        {status === 'recording' ? (
                            <>
                                <span className="relative ms-1 flex size-1.5 flex-shrink-0" aria-hidden="true">
                                    <span
                                        className={cn('relative inline-flex size-1.5 rounded-full', recordingBlink)}
                                        style={{ backgroundColor: micLive ? currentTheme.colors.status.error : 'transparent' }}
                                    />
                                </span>
                                <DictationWaveform subscribeLevel={subscribeLevel} className="block h-4 min-w-0 flex-1" />
                                <span className="typography-meta flex-shrink-0 tabular-nums" style={{ color: currentTheme.colors.surface.mutedForeground }}>
                                    {formatDuration(duration)}
                                </span>
                            </>
                        ) : status === 'uploading' || status === 'starting' ? (
                            <Spinner className="ms-1 text-muted-foreground" aria-hidden />
                        ) : null}
                        <div className={cn('ms-auto flex flex-shrink-0 items-center', isMobile ? 'gap-x-1' : 'gap-x-1.5 md:gap-x-3')}>
                            {conversation && status === 'recording' ? (
                                <>
                                    <button type="button" {...keepKeyboardFocusProps} disabled={!voice.running}
                                        aria-label={voice.muted ? t('voice.chat.unmute') : t('voice.chat.mute')}
                                        title={voice.muted ? t('voice.chat.unmute') : t('voice.chat.mute')}
                                        className={cn(footerIconButtonClass, 'disabled:opacity-50', isMobile && 'size-9')}
                                        onClick={() => conversation.toggleMute()}>
                                        <Icon name={voice.muted ? 'mic-off' : 'mic'} className={iconSizeClass} />
                                    </button>
                                    <button type="button" {...keepKeyboardFocusProps} disabled={!voice.running && (voice.detached ? !conversation.canResume() : !voice.allowed)}
                                        aria-label={voice.running ? t('voice.chat.pause') : t('voice.chat.resume')}
                                        title={voice.running ? t('voice.chat.pause') : t('voice.chat.resume')}
                                        className={cn(footerIconButtonClass, 'disabled:opacity-50', isMobile && 'size-9')}
                                        onClick={() => voice.running ? conversation.pause() : conversation.resume()}>
                                        <Icon name={voice.running ? 'pause' : 'play'} className={iconSizeClass} />
                                    </button>
                                    <button type="button" {...keepKeyboardFocusProps}
                                        aria-label={t('voice.chat.end')} title={t('voice.chat.end')}
                                        className={cn(footerIconButtonClass, 'text-[var(--status-error-text)]', isMobile && 'size-9')}
                                        onClick={conversation.finish}>
                                        <Icon name="phone-hang-up" className={iconSizeClass} />
                                    </button>
                                </>
                            ) : status === 'recording' ? (
                                <>
                                    <button
                                        type="button"
                                        {...keepKeyboardFocusProps}
                                        className={footerIconButtonClass}
                                        onClick={() => {
                                            void cancelDictation();
                                        }}
                                        title={t('chat.dictation.cancel')}
                                        aria-label={t('chat.dictation.cancel')}
                                    >
                                        <Icon name="close" className={iconSizeClass} />
                                    </button>
                                    <button
                                        type="button"
                                        {...keepKeyboardFocusProps}
                                        className={footerIconButtonClass}
                                        onClick={() => confirmWith('insert')}
                                        title={t('chat.dictation.insert')}
                                        aria-label={t('chat.dictation.insert')}
                                    >
                                        <Icon name="check" className={iconSizeClass} />
                                    </button>
                                    <button
                                        type="button"
                                        {...keepKeyboardFocusProps}
                                        className={cn(footerIconButtonClass, 'text-foreground')}
                                        onClick={() => confirmWith('send')}
                                        title={t('chat.dictation.insertAndSend')}
                                        aria-label={t('chat.dictation.insertAndSend')}
                                    >
                                        <Icon name="send-plane-2" className={sendIconSizeClass} />
                                    </button>
                                </>
                            ) : status === 'uploading' || status === 'starting' ? (
                                <button
                                    type="button"
                                    {...keepKeyboardFocusProps}
                                    className={footerIconButtonClass}
                                    onClick={() => {
                                        void cancelDictation();
                                    }}
                                    title={t('chat.dictation.cancel')}
                                    aria-label={t('chat.dictation.cancel')}
                                >
                                    <Icon name="close" className={iconSizeClass} />
                                </button>
                            ) : (
                                <>
                                    <button
                                        type="button"
                                        {...keepKeyboardFocusProps}
                                        className={footerIconButtonClass}
                                        onClick={discard}
                                        title={t('chat.dictation.discard')}
                                        aria-label={t('chat.dictation.discard')}
                                    >
                                        <Icon name="close" className={iconSizeClass} />
                                    </button>
                                    <button
                                        type="button"
                                        {...keepKeyboardFocusProps}
                                        className={footerIconButtonClass}
                                        onClick={retry}
                                        title={t('chat.dictation.retry')}
                                        aria-label={t('chat.dictation.retry')}
                                    >
                                        <Icon name="refresh" className={iconSizeClass} />
                                    </button>
                                    {partialTranscript.trim() ? (
                                        <button
                                            type="button"
                                            {...keepKeyboardFocusProps}
                                            className={footerIconButtonClass}
                                            onClick={() => {
                                                pendingActionRef.current = 'insert';
                                                acceptPartialTranscript();
                                            }}
                                            title={t('chat.dictation.insert')}
                                            aria-label={t('chat.dictation.insert')}
                                        >
                                            <Icon name="check" className={iconSizeClass} />
                                        </button>
                                    ) : null}
                                </>
                            )}
                        </div>
                    </div>
                </div>
            ) : null}
        </>
    );
};

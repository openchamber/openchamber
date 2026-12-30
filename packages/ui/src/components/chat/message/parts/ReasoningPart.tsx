import React from 'react';
import type { Part } from '@/lib/opencode/model';
import { cn } from '@/lib/utils';
import { isInvisibleText } from '@/lib/invisibleText';
import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { BusyDots } from '@/components/ui/busy-dots';
import { useI18n } from '@/lib/i18n';
import { useUIStore } from '@/stores/useUIStore';
import type { MarkdownVariant } from '../../MarkdownRendererImpl';
import { useStreamingTextThrottle } from '../../hooks/useStreamingTextThrottle';
import type { StreamPhase } from '../types';
import { useReasoningReveal } from '@/components/chat/search/reasoningReveal';
import { dispatchRowExpand } from '@/components/chat/lib/scroll/timelineScrollIntent';
import { afterDelay } from '@/lib/timing/afterDelay';
import { REASONING_BODY_EXIT_MS } from '@/hooks/useReasoningBody';
import { ReasoningBody } from './ReasoningBody';
import { getReasoningText, getReasoningSummary, REASONING_TITLE_CLASS, REASONING_DESCRIPTION_CLASS } from './reasoningPresentation';
import { SESSION_NOTICE_ERROR_ROW_CLASS, SESSION_NOTICE_WARNING_ROW_CLASS } from '../sessionNoticePresentation';

type PartWithText = Part & { text?: string; content?: string; time?: { start?: number; end?: number } };

type ReasoningTimelineBlockProps = {
    text: string;
    blockId: string;
    time?: { start?: number; end?: number };
    isStreaming?: boolean;
    actions?: React.ReactNode;
    body?: React.ReactNode;
    defaultExpanded?: boolean;
    expandWhileStreaming?: boolean;
    revealRequest?: number;
    reasoningMessageId?: string;
    presentation?: {
        icon: IconName;
        iconClassName?: string;
        title: React.ReactNode;
        truncateTitle?: boolean;
        tone?: 'error' | 'warning';
        expandLabel: string;
        collapseLabel: string;
        markdownVariant: MarkdownVariant;
        maxHeightClassName: string;
    };
};

type ExpansionState = {
    expanded: boolean;
    source: 'auto' | 'user';
};

export const ReasoningTimelineBlock: React.FC<ReasoningTimelineBlockProps> = ({
    text,
    blockId,
    time,
    isStreaming = false,
    actions,
    body,
    defaultExpanded,
    expandWhileStreaming = true,
    revealRequest = 0,
    reasoningMessageId,
    presentation,
}) => {
    const { t } = useI18n();
    const hasEnded = typeof time?.end === 'number';
    const canAutoExpand = expandWhileStreaming && isStreaming && !hasEnded;
    const [expansion, setExpansion] = React.useState<ExpansionState>(() => {
        if (defaultExpanded === true) {
            return { expanded: true, source: 'user' };
        }
        return { expanded: canAutoExpand, source: 'auto' };
    });
    const isExpanded = expansion.source === 'auto'
        ? canAutoExpand && expansion.expanded
        : expansion.expanded;
    const [shouldRenderExpandedContent, setShouldRenderExpandedContent] = React.useState(defaultExpanded === true || canAutoExpand);
    const [handledReveal, setHandledReveal] = React.useState(0);
    if (revealRequest !== 0 && revealRequest !== handledReveal) {
        setHandledReveal(revealRequest);
        setExpansion({ expanded: true, source: 'user' });
        setShouldRenderExpandedContent(true);
    }
    const contentId = React.useId();

    const summary = React.useMemo(() => (isStreaming ? '' : getReasoningSummary(text)), [isStreaming, text]);
    const toggleAriaLabel = isExpanded
        ? presentation?.collapseLabel ?? t('chat.reasoningTrace.collapseAria')
        : presentation?.expandLabel ?? t('chat.reasoningTrace.expandAria');
    const title = presentation?.title ?? t('chat.reasoningTrace.thinking');
    const errorTone = presentation?.tone === 'error';
    const warningTone = presentation?.tone === 'warning';
    const textColor = errorTone ? 'var(--status-error-text)' : warningTone ? 'var(--status-warning-text)' : 'var(--tools-description)';

    const rowRef = React.useRef<HTMLDivElement>(null);
    const handleToggle = React.useCallback(() => {
        if (!isExpanded) dispatchRowExpand(rowRef.current);
        setShouldRenderExpandedContent(true);
        setExpansion({ expanded: !isExpanded, source: 'user' });
    }, [isExpanded]);

    const handleKeyDown = React.useCallback((event: React.KeyboardEvent) => {
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            handleToggle();
        }
    }, [handleToggle]);

    React.useLayoutEffect(() => {
        setExpansion((prev) => {
            if (prev.source === 'user') {
                return prev;
            }
            if (prev.expanded === canAutoExpand) {
                return prev;
            }
            return { expanded: canAutoExpand, source: 'auto' };
        });
    }, [canAutoExpand]);

    React.useEffect(() => {
        if (isExpanded || isStreaming) {
            setShouldRenderExpandedContent(true);
            return;
        }

        if (!shouldRenderExpandedContent) {
            return;
        }

        if (typeof window === 'undefined') {
            setShouldRenderExpandedContent(false);
            return;
        }

        return afterDelay(REASONING_BODY_EXIT_MS, () => setShouldRenderExpandedContent(false));
    }, [isExpanded, isStreaming, shouldRenderExpandedContent]);

    if (!isStreaming && isInvisibleText(text)) {
        return null;
    }

    return (
        <div ref={rowRef} data-reasoning-block-id={blockId} data-reasoning-message-id={reasoningMessageId} data-message-text-export-root="true">
            <div
                role="button"
                tabIndex={0}
                aria-expanded={isExpanded}
                aria-controls={contentId}
                aria-label={toggleAriaLabel}
                className={cn(
                    'group/tool flex gap-1.5 pe-2 ps-px py-1.5 sm:py-1 rounded-xl cursor-pointer items-center',
                    errorTone && SESSION_NOTICE_ERROR_ROW_CLASS,
                    warningTone && SESSION_NOTICE_WARNING_ROW_CLASS,
                )}
                onClick={handleToggle}
                onKeyDown={handleKeyDown}
            >
                <div className={cn('flex items-center gap-1.5', presentation ? 'min-w-0 max-w-full' : 'flex-shrink-0')}>
                    <div className="relative h-3.5 w-3.5 flex-shrink-0 cursor-pointer">
                        <div
                            className={cn(
                                'absolute inset-0 transition-opacity',
                                isExpanded && 'opacity-0',
                                !isExpanded && 'group-hover/tool:opacity-0',
                            )}
                            style={{ color: 'var(--tools-icon)' }}
                        >
                            <Icon name={presentation?.icon ?? 'brain-ai-3'} className={cn('h-3.5 w-3.5', presentation?.iconClassName)} />
                        </div>
                        <div
                            className={cn(
                                'absolute inset-0 transition-opacity flex items-center justify-center',
                                isExpanded && 'opacity-100',
                                !isExpanded && 'opacity-0 group-hover/tool:opacity-100',
                            )}
                            style={{ color: 'var(--tools-icon)' }}
                        >
                            {isExpanded ? <Icon name="arrow-down-s" className="h-3.5 w-3.5" /> : <Icon name="arrow-right-s" className="h-3.5 w-3.5" />}
                        </div>
                    </div>

                    {isStreaming ? (
                        <span className={cn('flex items-center gap-1', REASONING_TITLE_CLASS)} style={{ color: 'var(--tools-description)' }}>
                            <span>{title}</span>
                            <BusyDots />
                        </span>
                    ) : (
                        <span
                            className={cn(REASONING_TITLE_CLASS, (errorTone || warningTone) && 'font-semibold', presentation?.truncateTitle && !isExpanded && 'min-w-0 truncate')}
                            style={{ color: textColor }}
                            title={presentation?.truncateTitle && typeof title === 'string' ? title : undefined}
                        >
                            {title}
                        </span>
                    )}
                </div>

                <div className={cn('flex items-center gap-1 flex-1 min-w-0', REASONING_DESCRIPTION_CLASS)} style={{ color: textColor }}>
                    {!isStreaming && !isExpanded && summary ? (
                        <span
                            className={cn('min-w-0 truncate', REASONING_DESCRIPTION_CLASS)}
                            style={{ color: textColor }}
                            title={summary}
                        >
                            {summary}
                        </span>
                    ) : (
                        <span className="min-w-0 flex-1" />
                    )}
                </div>
            </div>

            {shouldRenderExpandedContent ? (
                <ReasoningBody contentId={contentId} blockId={blockId} text={text} expanded={isExpanded} streaming={isStreaming}
                    onToggle={handleToggle} variant={presentation?.markdownVariant} maxHeightClassName={presentation?.maxHeightClassName}
                    actions={actions} body={body} />
            ) : null}
        </div>
    );
};

type ReasoningPartProps = {
    part: Part;
    messageId: string;
    streamPhase?: StreamPhase;
};

const ReasoningPart = React.memo(({
    part,
    messageId,
    streamPhase,
}: ReasoningPartProps) => {
    const expandWhileStreaming = useUIStore((state) => state.expandReasoningWhileStreaming);
    const revealRequest = useReasoningReveal(messageId);
    const partWithText = part as PartWithText;
    const textContent = React.useMemo(() => getReasoningText(partWithText), [partWithText]);
    const time = partWithText.time;
    // external: #2020 Cached reasoning without time.end is not evidence of live streaming.
    const isLiveStreamPhase = streamPhase === 'streaming' || streamPhase === 'cooldown';
    const isStreaming = isLiveStreamPhase && typeof time?.end !== 'number';
    const throttledText = useStreamingTextThrottle({
        text: textContent,
        isStreaming,
        identityKey: `${messageId}:${part.id ?? 'reasoning'}`,
    });
    if (!isStreaming && isInvisibleText(throttledText)) {
        return null;
    }

    return (
        <ReasoningTimelineBlock
            text={throttledText}
            blockId={part.id || `${messageId}-reasoning`}
            time={time}
            isStreaming={isStreaming}
            expandWhileStreaming={expandWhileStreaming}
            revealRequest={revealRequest}
            reasoningMessageId={messageId}
        />
    );
});

export default ReasoningPart;

import type { ReactNode } from 'react';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import { useReasoningBody, type ReasoningScroll } from '@/hooks/useReasoningBody';
import { MarkdownRenderer } from '../../MarkdownRenderer';
import type { MarkdownVariant } from '../../MarkdownRendererImpl';
import { BlockBody } from './BlockLine';
import { useStreamingTextThrottle } from '../../hooks/useStreamingTextThrottle';

type ReasoningBodyProps = {
    contentId: string;
    blockId: string;
    text: string;
    expanded: boolean;
    streaming: boolean;
    onToggle: () => void;
    variant?: MarkdownVariant;
    maxHeightClassName?: string;
    actions?: ReactNode;
    body?: ReactNode;
    savedScroll?: ReasoningScroll;
};

export function ReasoningBody({
    contentId, blockId, text, expanded, streaming, onToggle,
    variant = 'reasoning', maxHeightClassName = 'max-h-80', actions, body, savedScroll,
}: ReasoningBodyProps) {
    const { contentRef, scrollBoxRef, ...scrollHandlers } = useReasoningBody(expanded, streaming, savedScroll);

    return (
        <div ref={contentRef} id={contentId} aria-hidden={!expanded} style={{
            height: expanded ? 'auto' : '0px',
            overflow: expanded ? 'visible' : 'hidden',
            overflowAnchor: 'none',
        }}>
            <BlockBody onToggle={onToggle} style={{
                opacity: expanded ? 1 : 0,
                transform: expanded ? 'translateY(0)' : 'translateY(-4px)',
                transition: 'opacity 180ms ease-out, transform 180ms ease-out',
            }}>
                <ScrollableOverlay ref={scrollBoxRef} as="div" outerClassName={maxHeightClassName}
                    className="p-0" useScrollShadow scrollShadowSize={36} userIntentOnly
                    data-scrollable="true" {...scrollHandlers}>
                    <div>
                        <div data-message-text-export-source="true">
                            {body ?? <MarkdownRenderer content={text} messageId={blockId} isAnimated={false} isStreaming={streaming} variant={variant} />}
                        </div>
                        {actions ? (
                            <div className="mt-2 mb-1 flex items-center justify-start gap-1.5" data-message-actions="true">
                                <div className="flex items-center gap-1.5" data-message-action-group="true">{actions}</div>
                            </div>
                        ) : null}
                    </div>
                </ScrollableOverlay>
            </BlockBody>
        </div>
    );
}

export function StreamingReasoningBody(props: Pick<ReasoningBodyProps, 'contentId' | 'blockId' | 'text' | 'expanded' | 'streaming' | 'onToggle' | 'savedScroll'>) {
    const text = useStreamingTextThrottle({ text: props.text, isStreaming: props.streaming });
    return <ReasoningBody {...props} text={text} />;
}

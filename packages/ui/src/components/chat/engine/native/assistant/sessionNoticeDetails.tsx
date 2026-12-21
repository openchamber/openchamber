import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import { MarkdownRenderer } from '../../../MarkdownRenderer';
import type { IslandSink } from '../islandHub';

export function mountSessionNoticeDetails(host: HTMLElement, islands: IslandSink, text: string, blockId: string, onMount: () => void) {
    const ref = (node: HTMLDivElement | null) => { if (node) onMount(); };
    const body = (value: string) => (
        <ScrollableOverlay as="div" outerClassName="max-h-[60vh]" className="p-0"
            useScrollShadow scrollShadowSize={36} userIntentOnly data-scrollable="true">
            <div ref={ref}>
                <div data-message-text-export-source="true">
                    <MarkdownRenderer content={value} messageId={blockId} isAnimated={false} isStreaming={false} variant="assistant" />
                </div>
            </div>
        </ScrollableOverlay>
    );
    const handle = islands.mount(host, body(text));
    return { update: (value: string) => handle.update(body(value)), dispose: () => handle.dispose() };
}

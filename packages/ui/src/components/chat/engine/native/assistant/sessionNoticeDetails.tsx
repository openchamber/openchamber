import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import { MarkdownRenderer } from '../../../MarkdownRenderer';
import { HookResults } from '../../../message/HookResults';
import type { SessionNoticeLine } from '../../../message/sessionNoticePresentation';
import { GeneratedVideo } from '../../../message/SessionVideo';
import type { IslandSink } from '../islandHub';

type FoldedNotice = Extract<SessionNoticeLine, { mode: 'folded' }>;

export function mountSessionNoticeDetails(host: HTMLElement, islands: IslandSink, notice: FoldedNotice, blockId: string, directory: string | undefined, onMount: () => void) {
    const ref = (node: HTMLDivElement | null) => { if (node) onMount(); };
    const body = ({ text, video, hook }: FoldedNotice, folder: string | undefined) => (
        <ScrollableOverlay as="div" outerClassName="max-h-[60vh]" className="p-0"
            useScrollShadow scrollShadowSize={36} userIntentOnly data-scrollable="true">
            <div ref={ref}>
                <div data-message-text-export-source="true">
                    {hook ? <HookResults hook={hook} />
                        : video ? <GeneratedVideo notice={video} directory={folder ?? ''} />
                            : <MarkdownRenderer content={text} messageId={blockId} isAnimated={false} isStreaming={false} variant="assistant" />}
                </div>
            </div>
        </ScrollableOverlay>
    );
    const handle = islands.mount(host, body(notice, directory));
    return { update: (...args: Parameters<typeof body>) => handle.update(body(...args)), dispose: () => handle.dispose() };
}

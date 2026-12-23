import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import { MarkdownRenderer } from '../../../MarkdownRenderer';
import type { VideoNotice } from '@/lib/opencode/session-notices';
import { GeneratedVideo } from '../../../message/SessionVideo';
import type { IslandSink } from '../islandHub';

export function mountSessionNoticeDetails(host: HTMLElement, islands: IslandSink, text: string, blockId: string, video: VideoNotice | undefined, directory: string | undefined, onMount: () => void) {
    const ref = (node: HTMLDivElement | null) => { if (node) onMount(); };
    const body = (value: string, clip: VideoNotice | undefined, folder: string | undefined) => (
        <ScrollableOverlay as="div" outerClassName="max-h-[60vh]" className="p-0"
            useScrollShadow scrollShadowSize={36} userIntentOnly data-scrollable="true">
            <div ref={ref}>
                <div data-message-text-export-source="true">
                    {clip ? <GeneratedVideo notice={clip} directory={folder ?? ''} />
                        : <MarkdownRenderer content={value} messageId={blockId} isAnimated={false} isStreaming={false} variant="assistant" />}
                </div>
            </div>
        </ScrollableOverlay>
    );
    const handle = islands.mount(host, body(text, video, directory));
    return { update: (...args: Parameters<typeof body>) => handle.update(body(...args)), dispose: () => handle.dispose() };
}

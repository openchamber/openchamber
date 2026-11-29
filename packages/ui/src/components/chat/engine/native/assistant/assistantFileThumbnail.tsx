import { StatusImage } from '@/components/ui/status-image';
import { islandHost } from '../dom';
import type { IslandSink } from '../islandHub';

export function mountAssistantFileThumbnail(islands: IslandSink, src: string, alt: string) {
    const host = islandHost();
    const island = islands.mount(host, <StatusImage src={src} alt={alt} variant="thumbnail"
        className="h-full w-full" imgClassName="h-full w-full object-cover" lazy />);
    return { host, dispose: island.dispose };
}

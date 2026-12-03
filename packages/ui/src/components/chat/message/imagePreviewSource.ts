import { fetchBypassingRuntimeBridge } from '@/lib/runtime-fetch';
import { isVSCodeRuntime } from '@/lib/desktop';
import type { ToolPopupContent } from './types';

export type GalleryItem = NonNullable<NonNullable<ToolPopupContent['image']>['gallery']>[number];

export function imageLoader(image: GalleryItem | undefined): (() => Promise<Blob>) | null {
    if (!image || isVSCodeRuntime()) return null;
    if (image.blob) {
        const blob = image.blob;
        return () => Promise.resolve(blob);
    }
    if (image.load) return image.load;
    const { url } = image;
    if (/^(?:data|blob):/i.test(url)) return () => fetchBypassingRuntimeBridge(url).then((response) => response.blob());
    return null;
}

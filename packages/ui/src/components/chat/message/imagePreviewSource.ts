import { fetchBypassingRuntimeBridge, runtimeFetch } from '@/lib/runtime-fetch';
import { readAssetBlob } from '@/lib/runtime-asset';
import { isVSCodeRuntime } from '@/lib/desktop';
import type { PopupImageSource } from './types';

export type GalleryItem = PopupImageSource;

const URL_TOKEN_PARAM = 'oc_url_token';
const MAX_PREVIEW_BYTES = 50 * 1024 * 1024;
const MAX_PREVIEW_PIXELS = 100_000_000;

export const exceedsPreviewLimits = (bytes: Blob | undefined, size?: { width: number; height: number }): boolean => (
    (bytes !== undefined && bytes.size > MAX_PREVIEW_BYTES) || (size !== undefined && size.width * size.height > MAX_PREVIEW_PIXELS)
);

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

const keylessRuntimeAsset = (source: string): string | null => {
    let url: URL;
    try {
        url = new URL(source, window.location.href);
    } catch {
        return null;
    }
    const keyed = url.searchParams.has(URL_TOKEN_PARAM);
    if (!keyed && !(url.origin === window.location.origin && url.pathname.startsWith('/api/'))) return null;
    url.searchParams.delete(URL_TOKEN_PARAM);
    return url.toString();
};

const loadRuntimeAsset = (url: string) => async (signal?: AbortSignal): Promise<Blob> => {
    const abort = signal ?? new AbortController().signal;
    const response = await runtimeFetch(url, { signal: abort });
    if (!response.ok) throw new Error(`Image read failed (${response.status})`);
    return readAssetBlob(response, MAX_PREVIEW_BYTES, abort);
};

export const pictureSourceOf = (source: string): Pick<PopupImageSource, 'url' | 'load' | 'protected'> => {
    if (/^(?:data|blob):/i.test(source)) return { url: source };
    const keyless = keylessRuntimeAsset(source);
    return keyless ? { url: keyless, protected: true, load: loadRuntimeAsset(keyless) } : { url: source };
};

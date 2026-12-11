import { fetchBypassingRuntimeBridge } from '@/lib/runtime-fetch';
import { isVSCodeRuntime } from '@/lib/desktop';
import type { ToolPopupContent } from './types';

export type GalleryItem = NonNullable<NonNullable<ToolPopupContent['image']>['gallery']>[number];

const EXTENSION_BY_IMAGE_MIME = new Map([
    ['image/png', 'png'],
    ['image/jpeg', 'jpg'],
    ['image/jpg', 'jpg'],
    ['image/gif', 'gif'],
    ['image/webp', 'webp'],
    ['image/avif', 'avif'],
    ['image/jxl', 'jxl'],
    ['image/bmp', 'bmp'],
    ['image/x-ms-bmp', 'bmp'],
    ['image/x-icon', 'ico'],
    ['image/vnd.microsoft.icon', 'ico'],
    ['image/tiff', 'tiff'],
    ['image/heic', 'heic'],
    ['image/heif', 'heif'],
    ['image/svg+xml', 'svg'],
]);

const MATCHING_EXTENSIONS_BY_MIME = new Map<string, readonly string[]>([
    ['image/png', ['png']],
    ['image/jpeg', ['jpg', 'jpeg']],
    ['image/jpg', ['jpg', 'jpeg']],
    ['image/gif', ['gif']],
    ['image/webp', ['webp']],
    ['image/avif', ['avif']],
    ['image/jxl', ['jxl']],
    ['image/bmp', ['bmp']],
    ['image/x-ms-bmp', ['bmp']],
    ['image/x-icon', ['ico']],
    ['image/vnd.microsoft.icon', ['ico']],
    ['image/tiff', ['tif', 'tiff']],
    ['image/heic', ['heic']],
    ['image/heif', ['heif']],
    ['image/svg+xml', ['svg']],
]);

const SAFE_RASTER_EXTENSIONS = new Set([
    'png',
    'jpg',
    'jpeg',
    'gif',
    'webp',
    'avif',
    'jxl',
    'bmp',
    'ico',
    'tif',
    'tiff',
    'heic',
    'heif',
]);

export function savedImageName(filename: string | undefined, blob: Blob): string {
    const raw = filename?.split(/[\\/]/).pop()?.trim() || 'image';
    const name = raw.replace(/[*?"<>|\p{Cc}]+/gu, ' ').trim() || 'image';
    const mime = blob.type.split(';')[0]?.trim().toLowerCase() ?? '';
    const match = /\.([A-Za-z0-9]+)$/.exec(name);
    const ext = match?.[1]?.toLowerCase();
    const expected = EXTENSION_BY_IMAGE_MIME.get(mime);
    if (expected) {
        const allowed = MATCHING_EXTENSIONS_BY_MIME.get(mime) ?? [expected];
        return ext && allowed.includes(ext) ? name : `${name}.${expected}`;
    }
    if (ext && SAFE_RASTER_EXTENSIONS.has(ext)) {
        return name;
    }
    return `${name}.bin`;
}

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

import React from 'react';

export type ThumbnailSource = { url: string; blob?: Blob; waitsForBytes?: boolean; unavailable?: boolean };
type ThumbnailStatus = 'idle' | 'ready' | 'failed';

const MAX_PARALLEL_DECODES = 3;
const MAX_THUMBNAIL_SOURCE_PIXELS = 100_000_000;
let running = 0;
const queue: Array<() => void> = [];

const runLimited = <T>(task: () => Promise<T>): Promise<T> => new Promise((resolve, reject) => {
    const start = () => {
        running += 1;
        task().then(resolve, reject).finally(() => {
            running -= 1;
            queue.shift()?.();
        });
    };
    if (running < MAX_PARALLEL_DECODES) start();
    else queue.push(start);
});

const drawThumbnail = async (source: ThumbnailSource, side: number, signal: AbortSignal): Promise<ImageBitmap> => {
    const objectUrl = source.blob ? URL.createObjectURL(source.blob) : null;
    try {
        const image = new Image();
        image.decoding = 'async';
        image.referrerPolicy = 'no-referrer';
        await new Promise<void>((resolve, reject) => {
            image.onload = () => resolve();
            image.onerror = () => reject(new Error('Thumbnail failed to load'));
            image.src = objectUrl ?? source.url;
        });
        if (signal.aborted) throw new DOMException('Thumbnail no longer shown', 'AbortError');
        if (image.naturalWidth * image.naturalHeight > MAX_THUMBNAIL_SOURCE_PIXELS) throw new Error('Picture too large to draw');
        const scale = Math.min(1, side / image.naturalWidth, side / image.naturalHeight);
        const bitmap = await createImageBitmap(image, {
            resizeWidth: Math.max(1, Math.round(image.naturalWidth * scale)),
            resizeHeight: Math.max(1, Math.round(image.naturalHeight * scale)),
            resizeQuality: 'medium',
        });
        image.src = '';
        return bitmap;
    } finally {
        if (objectUrl) URL.revokeObjectURL(objectUrl);
    }
};

export function useThumbnailBitmap(source: ThumbnailSource, active: boolean, cssSide: number, needBytes?: () => void) {
    const canvasNodeRef = React.useRef<HTMLCanvasElement | null>(null);
    const [shown, setShown] = React.useState<{ source: ThumbnailSource; status: ThumbnailStatus } | null>(null);
    const status = source.unavailable ? 'failed' : shown?.source === source ? shown.status : 'idle';

    const needBytesRef = React.useRef(needBytes);
    needBytesRef.current = needBytes;

    React.useEffect(() => {
        if (!active || source.unavailable) return undefined;
        if (source.waitsForBytes && !source.blob) {
            needBytesRef.current?.();
            return undefined;
        }
        const controller = new AbortController();
        const pixelRatio = Math.min(3, window.devicePixelRatio || 1);
        void runLimited(() => (controller.signal.aborted
            ? Promise.reject(new DOMException('Thumbnail no longer shown', 'AbortError'))
            : drawThumbnail(source, Math.round(cssSide * pixelRatio), controller.signal)))
            .then((bitmap) => {
                const canvas = canvasNodeRef.current;
                if (controller.signal.aborted || !canvas) {
                    bitmap.close();
                    return;
                }
                canvas.width = bitmap.width;
                canvas.height = bitmap.height;
                canvas.style.width = `${bitmap.width / pixelRatio}px`;
                canvas.style.height = `${bitmap.height / pixelRatio}px`;
                canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
                bitmap.close();
                setShown({ source, status: 'ready' });
            }, () => {
                if (!controller.signal.aborted) setShown({ source, status: 'failed' });
            });
        return () => {
            controller.abort();
            const canvas = canvasNodeRef.current;
            if (canvas) {
                canvas.width = 0;
                canvas.height = 0;
            }
            setShown((previous) => (previous?.status === 'ready' ? null : previous));
        };
    }, [active, cssSide, source]);

    const canvasRef = React.useCallback((node: HTMLCanvasElement | null) => {
        canvasNodeRef.current = node;
    }, []);

    return { canvasRef, status };
}

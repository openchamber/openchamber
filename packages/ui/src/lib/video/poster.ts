import React from 'react';
import type { PopupVideoSource } from '@/components/chat/message/types';
import { useRawAssetUrl } from '@/components/views/files/useRawAssetUrl';
import { useEffectiveDirectory } from '@/hooks/useEffectiveDirectory';
import { isDesktopLocalOriginActive, isVSCodeRuntime } from '@/lib/desktop';
import { traitsOf } from '@/lib/locations/traits';
import { isFilePathWithinDirectory } from '@/lib/path-utils';
import { readAssetBlob } from '@/lib/runtime-asset';
import { fetchBypassingRuntimeBridge, runtimeFetch } from '@/lib/runtime-fetch';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { afterDelay } from '@/lib/timing/afterDelay';
import { MAX_SAVED_ATTACHMENT_BYTES } from '@/sync/input-store';

type Poster = { thumbnail: string; duration: string };

export function videoDuration(duration: number) {
    const seconds = Math.round(duration);
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export type PosterOwner = { type: string };
let posters = new WeakMap<PosterOwner, { source: string; scope: string; poster: Poster }>();
let admissions = 0;

export function cachedPoster(owner: PosterOwner, source: string, scope: string): Poster | undefined {
    const hit = posters.get(owner);
    return hit?.source === source && hit.scope === scope ? hit.poster : undefined;
}

export function extractVideoPoster(owner: PosterOwner, source: string, scope: string, src: string, signal: AbortSignal): Promise<Poster | null> {
    const cached = cachedPoster(owner, source, scope);
    if (cached || signal.aborted) return Promise.resolve(cached ?? null);
    return new Promise(resolve => {
        const video = document.createElement('video');
        const canvas = document.createElement('canvas');
        const finish = (poster: Poster | null) => {
            cancelTimeout();
            signal.removeEventListener('abort', fail);
            video.onloadeddata = video.onseeked = video.onerror = null;
            video.removeAttribute('src');
            video.load();
            if (poster) {
                if (admissions === 32) {
                    posters = new WeakMap();
                    admissions = 0;
                }
                posters.set(owner, { source, scope, poster });
                admissions++;
            }
            resolve(poster);
        };
        const fail = () => finish(null);
        const cancelTimeout = afterDelay(10000, fail);
        signal.addEventListener('abort', fail, { once: true });
        const samples = [0.15, 0.5, 1, 2];
        const capture = () => {
            try {
                const { videoWidth: w, videoHeight: h, duration } = video;
                if (!w || !h || !Number.isFinite(duration) || duration <= 0) return fail();
                const scale = Math.min(1, 256 / w, 256 / h);
                canvas.width = Math.max(1, Math.round(w * scale));
                canvas.height = Math.max(1, Math.round(h * scale));
                const context = canvas.getContext('2d', { willReadFrequently: true });
                if (!context) return fail();
                context.drawImage(video, 0, 0, canvas.width, canvas.height);
                const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
                let lit = 0;
                for (let i = 0; i < pixels.length; i += 16) {
                    if (pixels[i] + pixels[i + 1] + pixels[i + 2] > 48) lit++;
                }
                const next = samples.shift();
                const limit = duration * 0.9;
                if (lit <= pixels.length / 1600 && next !== undefined && video.currentTime < limit) {
                    if (next >= limit) samples.length = 0;
                    video.currentTime = Math.min(limit, next);
                    return;
                }
                const thumbnail = canvas.toDataURL('image/jpeg', 0.75);
                if (!thumbnail.startsWith('data:image/')) return fail();
                finish({ thumbnail, duration: videoDuration(duration) });
            } catch {
                fail();
            }
        };
        video.muted = video.playsInline = true;
        video.preload = 'auto';
        video.crossOrigin = 'anonymous';
        video.onloadeddata = video.onseeked = capture;
        video.onerror = fail;
        video.src = src;
    });
}

const isUpload = (path: string) => /[\\/]openchamber[\\/][a-f0-9]{16}[\\/][^\\/]+$/.test(path);

export function videoReadTarget(video: Extract<PopupVideoSource, { path: string }>, directory: string) {
    const { path, reference } = video;
    if (isUpload(path)) return { path, directory, outsideWorkspace: true };
    if (reference === 'desktop') {
        return isDesktopLocalOriginActive() ? { path, directory: '', outsideWorkspace: true } : null;
    }
    if (reference === 'disk' && traitsOf(directory).foreignDisk) return null;
    return { path, directory, outsideWorkspace: !isFilePathWithinDirectory(path, directory) };
}

export async function readVideoFile(video: PopupVideoSource, directory: string, signal: AbortSignal) {
    if ('file' in video) return video.file;
    let response: Response;
    if ('path' in video) {
        const target = videoReadTarget(video, directory);
        if (!target) throw new Error('Video source unavailable');
        response = await runtimeFetch('/api/fs/raw', {
            query: { path: target.path, directory: target.directory || undefined, allowOutsideWorkspace: target.outsideWorkspace ? 'true' : undefined },
            signal,
        });
    } else {
        response = await fetchBypassingRuntimeBridge(video.url, { signal });
    }
    if (!response.ok) throw new Error('Video read failed');
    return readAssetBlob(response, MAX_SAVED_ATTACHMENT_BYTES, signal);
}

export function useVideoSource(video: PopupVideoSource | null, maxBytes?: number) {
    const directory = useEffectiveDirectory() ?? '';
    const runtime = getRuntimeKey();
    const target = video && 'path' in video ? videoReadTarget(video, directory) : null;
    const path = target?.path ?? '';
    const file = video && 'file' in video ? video.file : undefined;
    const webview = isVSCodeRuntime();
    const [held, setHeld] = React.useState<{ key: File | string; src: string }>();
    const key = file ?? (webview && path ? JSON.stringify([runtime, directory, path]) : '');
    const raw = useRawAssetUrl(target && !webview ? {
        runtime, ...target, revision: '', maxBytes,
    } : null, ignoreAssetError);
    React.useEffect(() => {
        if (!key) {
            setHeld(undefined);
            return;
        }
        if (file && !webview) {
            const src = URL.createObjectURL(file);
            setHeld({ key, src });
            return () => URL.revokeObjectURL(src);
        }
        const controller = new AbortController();
        const reader = new FileReader();
        const fail = () => {
            if (!controller.signal.aborted) setHeld({ key, src: '' });
        };
        reader.onerror = fail;
        reader.onload = () => {
            if (!controller.signal.aborted) setHeld({ key, src: String(reader.result ?? '') });
        };
        void readVideoFile(file ? { file } : { path }, directory, controller.signal).then(blob => {
            if (!controller.signal.aborted) reader.readAsDataURL(blob);
        }).catch(fail);
        return () => {
            controller.abort();
            reader.abort();
        };
    }, [key, file, webview, path, directory]);
    if (key) return { src: held?.key === key ? held.src : '', loading: held?.key !== key };
    if (video && 'url' in video) return { src: video.url, loading: false };
    return raw;
}

const ignoreAssetError = () => {};

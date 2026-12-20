import { toDataUrl } from '@/lib/relay/inline-document';
import { readAssetBlob } from '@/lib/runtime-asset';
import { fetchBypassingRuntimeBridge } from '@/lib/runtime-fetch';
import { afterDelay } from '@/lib/timing/afterDelay';
import { withDeadline } from '@/lib/timing/withDeadline';

const MAX_ENTRIES = 200;
const MAX_BYTES = 256 * 1024;
const MAX_TOTAL_CHARS = 8 * 1024 * 1024;
const REFRESH_AFTER_MS = 5 * 60 * 1000;
const REQUEST_DEADLINE_MS = 8_000;
const RETRY_DELAYS_MS = [1_500, 5_000, 30_000];
const DEMAND_COOLDOWN_MS = 30_000;

type CachedLogo = { src: string; fetchedAt: number };
type LogoWatch = {
    listeners: Set<() => void>;
    cancel?: () => void;
    exhausted?: { retryAt: number; stopListening: () => void };
};

const entries = new Map<string, CachedLogo>();
const watches = new Map<string, LogoWatch>();
let totalChars = 0;

const trim = (): void => {
    if (entries.size <= MAX_ENTRIES && totalChars <= MAX_TOTAL_CHARS) return;
    for (const [url, entry] of entries) {
        if (watches.has(url)) continue;
        entries.delete(url);
        totalChars -= entry.src.length;
        if (entries.size <= MAX_ENTRIES && totalChars <= MAX_TOTAL_CHARS) break;
    }
};

export const getCachedProviderLogo = (url: string): string | null => entries.get(url)?.src ?? null;

const readLogo = async (url: string, signal: AbortSignal): Promise<string> => {
    const response = await fetchBypassingRuntimeBridge(url, {
        cache: 'no-cache',
        credentials: 'omit',
        headers: { Accept: 'image/*' },
        signal,
    });
    if (!response.ok || !response.headers.get('content-type')?.toLowerCase().startsWith('image/')) {
        void response.body?.cancel().catch(() => {});
        throw new Error('Provider logo response is not an image');
    }
    const blob = await readAssetBlob(response, MAX_BYTES, signal);
    if (blob.type.split(';')[0] === 'image/svg+xml') {
        const svg = new DOMParser().parseFromString(await blob.text(), 'image/svg+xml');
        if (svg.documentElement?.localName !== 'svg' || svg.getElementsByTagName('parsererror').length) {
            throw new Error('Invalid provider SVG');
        }
    }
    const src = await toDataUrl(blob);
    signal.throwIfAborted();
    const image = document.createElement('img');
    const abort = () => image.removeAttribute('src');
    signal.addEventListener('abort', abort, { once: true });
    try {
        image.src = src;
        await image.decode();
        return src;
    } finally {
        signal.removeEventListener('abort', abort);
    }
};

const load = async (url: string, watch: LogoWatch, attempt = 0): Promise<void> => {
    watch.exhausted?.stopListening();
    watch.exhausted = undefined;
    const controller = new AbortController();
    watch.cancel = () => controller.abort();
    let src: string;
    try {
        src = await withDeadline(REQUEST_DEADLINE_MS, readLogo(url, controller.signal), 'Provider logo');
    } catch {
        if (controller.signal.aborted) return;
        const delay = RETRY_DELAYS_MS[attempt];
        if (delay !== undefined) {
            watch.cancel = afterDelay(delay, () => { void load(url, watch, attempt + 1); });
        } else {
            const retryOnline = () => { void load(url, watch); };
            window.addEventListener('online', retryOnline, { once: true });
            watch.cancel = undefined;
            watch.exhausted = {
                retryAt: Date.now() + DEMAND_COOLDOWN_MS,
                stopListening: () => window.removeEventListener('online', retryOnline),
            };
        }
        return;
    } finally {
        controller.abort();
    }
    if (watches.get(url) !== watch) return;
    watch.cancel = undefined;
    const previous = entries.get(url);
    totalChars += src.length - (previous?.src.length ?? 0);
    entries.delete(url);
    entries.set(url, { src, fetchedAt: Date.now() });
    trim();
    if (src !== previous?.src) {
        for (const listener of watch.listeners) listener();
    }
};

export const subscribeProviderLogo = (url: string, listener: () => void): (() => void) => {
    let watch = watches.get(url);
    if (!watch) {
        watch = { listeners: new Set() };
        watches.set(url, watch);
    }
    watch.listeners.add(listener);
    const entry = entries.get(url);
    const now = Date.now();
    if (!watch.cancel && (!watch.exhausted || now >= watch.exhausted.retryAt)
        && (!entry || now - entry.fetchedAt >= REFRESH_AFTER_MS)) {
        void load(url, watch);
    }
    return () => {
        watch.listeners.delete(listener);
        if (watch.listeners.size > 0) return;
        watch.cancel?.();
        watch.exhausted?.stopListening();
        watches.delete(url);
        trim();
    };
};

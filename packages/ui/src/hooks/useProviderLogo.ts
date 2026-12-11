import { useState, useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { providerLogoUploadSupported } from '@/lib/customProviderLogos';
import { guestProviderLogoOf } from '@/lib/guests/provider-logos';
import {
    forgetCachedProviderLogo,
    getCachedProviderLogo,
    refreshProviderLogo,
    rememberProviderLogo,
    shouldRefreshProviderLogo,
    subscribeProviderLogo,
} from '@/lib/providerLogoCache';
import { afterDelay } from '@/lib/timing/afterDelay';
import { useUIStore } from '@/stores/useUIStore';

type LogoSource = 'local' | 'remote' | 'none';

interface UseProviderLogoReturn {
    src: string | null;
    onError: () => void;
    onLoad: () => void;
    hasLogo: boolean;
    isBundled: boolean;
    retryKey: number;
    retrying: boolean;
}

const PROVIDER_LOGO_RETRY_DELAYS_MS = [1500, 5000] as const;

export const providerLogoRetryDelay = (attempt: number): number | null =>
    PROVIDER_LOGO_RETRY_DELAYS_MS[attempt] ?? null;

const loadLocalLogoModules = (): Record<string, string> => {
    try {
        return import.meta.glob<string>('../assets/provider-logos/*.svg', {
            eager: true,
            import: 'default',
        });
    } catch {
        return {};
    }
};

const localLogoModules = loadLocalLogoModules();

const LOCAL_PROVIDER_LOGO_MAP = new Map<string, string>();
const PRELOADED_LOGO_SRCS = new Set<string>();

const LOGO_ALIAS = new Map<string, string>([
    ['codex', 'openai'],
    ['chatgpt', 'openai'],
    ['claude', 'anthropic'],
    ['claude-agent', 'claude-code'],
    ['cline-pass', 'cline'],
    ['gemini', 'google'],
    ['evroc-ai', 'evroc'],
    ['evrocai', 'evroc'],
    ['ollama-cloud', 'ollama'],
    ['wafer-ai', 'wafer.ai'],
    ['wafer', 'wafer.ai'],
    ['copilot', 'github-copilot'],
]);

const BRAND_LOGO_ALIAS = new Map<string, string>([
    ['glm', 'zhipuai-coding-plan'],
    ['zhipu-ai', 'zhipuai-coding-plan'],
    ['grok', 'xai'],
    ['x-ai', 'xai'],
    ['kimi', 'kimi-for-coding'],
    ['moonshotai', 'kimi-for-coding'],
    ['moonshot-ai', 'kimi-for-coding'],
    ['minimax', 'minimax-coding-plan'],
    ['minimax-cn', 'minimax-cn-coding-plan'],
    ['bailian', 'bailian-coding-plan'],
    ['z-ai', 'zai'],
    ['lm-studio', 'lmstudio'],
    ['open-router', 'openrouter'],
    ['mistral-ai', 'mistral'],
    ['perplexity-ai', 'perplexity'],
    ['together-ai', 'togetherai'],
    ['hugging-face', 'huggingface'],
    ['fireworks', 'fireworks-ai'],
    ['deepseek-ai', 'deepseek'],
    ['cohere-ai', 'cohere'],
]);

const REMOTE_LOGO_ALIAS = new Map<string, string>([
    ['kimi-for-coding', 'moonshotai'],
    ['alibaba-token-plan-cn', 'alibaba-token-plan'],
]);

const aliasOf = (id: string, withBrands: boolean) => LOGO_ALIAS.get(id) ?? (withBrands ? BRAND_LOGO_ALIAS.get(id) : undefined);

const normalizeProviderId = (providerId: string | null | undefined) => {
    return (providerId ?? '')
        .toLowerCase()
        .trim()
        .replace(/^models\./, '')
        .replace(/^provider\./, '')
        .replace(/\s+/g, '-');
};

const buildLogoCandidates = (providerId: string | null | undefined, withBrands = true) => {
    const normalized = normalizeProviderId(providerId);
    if (!normalized) {
        return [] as string[];
    }

    const compact = normalized.replace(/[^a-z0-9_\-./:]/g, '');
    const primary = compact.split(/[/:]/)[0] || compact;
    const prefixAlias = compact.startsWith('exe-') ? 'exe-dev' : compact.startsWith('gocode-') ? 'gocode' : undefined;
    const candidates = [prefixAlias, aliasOf(compact, withBrands), aliasOf(primary, withBrands), compact, primary]
        .filter((value): value is string => Boolean(value && value.length > 0));

    return [...new Set(candidates)];
};

export const providerLogoIds = (providerId: string): string[] => [providerId, ...buildLogoCandidates(providerId, false)];

const remoteLogoIdOf = (candidates: readonly string[]): string | null => {
    const first = candidates[0];
    return first ? REMOTE_LOGO_ALIAS.get(first) ?? first : null;
};

const resolveProviderLogoSrc = (providerId: string | null | undefined): string | null => {
    const candidates = buildLogoCandidates(providerId);
    const localResolvedId = candidates.find((candidate) => LOCAL_PROVIDER_LOGO_MAP.has(candidate)) ?? null;
    const localLogoSrc = localResolvedId ? LOCAL_PROVIDER_LOGO_MAP.get(localResolvedId) ?? null : null;
    if (localLogoSrc) {
        return localLogoSrc;
    }

    const remoteResolvedId = remoteLogoIdOf(candidates);
    return remoteResolvedId ? `https://models.dev/logos/${remoteResolvedId}.svg` : null;
};

const preloadProviderLogo = (providerId: string | null | undefined): void => {
    if (typeof Image === 'undefined') return;
    if (providerId && providerLogoUploadSupported() && useUIStore.getState().customProviderLogos[providerId]) return;
    if (providerId && guestProviderLogoOf(providerLogoIds(providerId))) return;
    const src = resolveProviderLogoSrc(providerId);
    if (!src || PRELOADED_LOGO_SRCS.has(src)) return;

    PRELOADED_LOGO_SRCS.add(src);
    const image = new Image();
    image.decoding = 'async';
    image.onerror = () => {
        PRELOADED_LOGO_SRCS.delete(src);
    };
    image.src = src;
    void image.decode?.().catch(() => undefined);
};

export const preloadProviderLogos = (providerIds: readonly (string | null | undefined)[]): void => {
    for (const providerId of providerIds) {
        preloadProviderLogo(providerId);
    }
};

for (const [path, url] of Object.entries(localLogoModules)) {
    const match = path.match(/provider-logos\/([^/]+)\.svg$/i);
    if (match?.[1] && url) {
        LOCAL_PROVIDER_LOGO_MAP.set(match[1].toLowerCase(), url);
    }
}

export function providerLogoSources(providerId: string | null | undefined) {
    const candidates = buildLogoCandidates(providerId);
    const localResolvedId = candidates.find((candidate) => LOCAL_PROVIDER_LOGO_MAP.has(candidate)) ?? null;
    const remoteResolvedId = remoteLogoIdOf(candidates);
    return {
        localLogoSrc: localResolvedId ? LOCAL_PROVIDER_LOGO_MAP.get(localResolvedId) ?? null : null,
        remoteLogoSrc: remoteResolvedId ? `https://models.dev/logos/${remoteResolvedId}.svg` : null,
    };
}

const useCachedProviderLogo = (url: string | null) => {
    const subscribe = useCallback(
        (listener: () => void) => (url ? subscribeProviderLogo(url, listener) : () => undefined),
        [url],
    );
    const getSnapshot = useCallback(() => (url ? getCachedProviderLogo(url) : null), [url]);
    return useSyncExternalStore(subscribe, getSnapshot, () => null);
};

export function useProviderLogo(providerId: string | null | undefined): UseProviderLogoReturn {
    const { localLogoSrc, remoteLogoSrc } = providerLogoSources(providerId);
    const hasLocalLogo = Boolean(localLogoSrc);
    const cachedLogo = useCachedProviderLogo(remoteLogoSrc);

    const [source, setSource] = useState<LogoSource>(hasLocalLogo ? 'local' : 'remote');
    const [retryKey, setRetryKey] = useState(0);
    const [retrying, setRetrying] = useState(false);
    const sourceRef = useRef(source);
    sourceRef.current = source;
    const attemptRef = useRef(0);
    const cancelRetryRef = useRef<(() => void) | null>(null);

    const clearRetry = useCallback(() => {
        cancelRetryRef.current?.();
        cancelRetryRef.current = null;
    }, []);

    useEffect(() => {
        clearRetry();
        attemptRef.current = 0;
        setRetrying(false);
        setSource(hasLocalLogo ? 'local' : 'remote');
    }, [hasLocalLogo, localLogoSrc, remoteLogoSrc, providerId, clearRetry]);

    useEffect(() => () => clearRetry(), [clearRetry]);

    useEffect(() => {
        if (!cachedLogo || !remoteLogoSrc || (hasLocalLogo && source !== 'remote')) return;
        if (!shouldRefreshProviderLogo(cachedLogo)) return;
        void refreshProviderLogo(remoteLogoSrc);
    }, [cachedLogo, hasLocalLogo, remoteLogoSrc, source]);

    useEffect(() => {
        if (!cachedLogo) return;
        clearRetry();
        attemptRef.current = 0;
        setRetrying(false);
        if (source === 'none') setSource('remote');
    }, [cachedLogo, clearRetry, source]);

    const handleLoad = useCallback(() => {
        clearRetry();
        attemptRef.current = 0;
        setRetrying(false);
        if (sourceRef.current === 'remote' && remoteLogoSrc && !getCachedProviderLogo(remoteLogoSrc)) {
            rememberProviderLogo(remoteLogoSrc);
        }
    }, [clearRetry, remoteLogoSrc]);

    const handleError = useCallback(() => {
        if (sourceRef.current === 'local' && hasLocalLogo) {
            clearRetry();
            attemptRef.current = 0;
            setRetrying(false);
            setSource('remote');
            return;
        }
        if (sourceRef.current === 'remote' && remoteLogoSrc && getCachedProviderLogo(remoteLogoSrc)) {
            forgetCachedProviderLogo(remoteLogoSrc);
            return;
        }
        if (sourceRef.current === 'remote' && remoteLogoSrc) {
            const delay = providerLogoRetryDelay(attemptRef.current);
            if (delay !== null) {
                attemptRef.current += 1;
                setRetrying(true);
                clearRetry();
                cancelRetryRef.current = afterDelay(delay, () => {
                    cancelRetryRef.current = null;
                    setRetryKey((key) => key + 1);
                });
                return;
            }
        }
        setRetrying(false);
        setSource('none');
    }, [clearRetry, hasLocalLogo, remoteLogoSrc]);

    if (!localLogoSrc && !remoteLogoSrc) {
        return { src: null, onError: handleError, onLoad: handleLoad, hasLogo: false, isBundled: false, retryKey, retrying };
    }

    if (source === 'local' && localLogoSrc) {
        return {
            src: localLogoSrc,
            onError: handleError,
            onLoad: handleLoad,
            hasLogo: true,
            isBundled: true,
            retryKey,
            retrying,
        };
    }

    if (remoteLogoSrc && (source === 'remote' || cachedLogo)) {
        return {
            src: cachedLogo?.dataUrl ?? remoteLogoSrc,
            onError: handleError,
            onLoad: handleLoad,
            hasLogo: true,
            isBundled: false,
            retryKey,
            retrying,
        };
    }

    return { src: null, onError: handleError, onLoad: handleLoad, hasLogo: false, isBundled: false, retryKey, retrying };
}

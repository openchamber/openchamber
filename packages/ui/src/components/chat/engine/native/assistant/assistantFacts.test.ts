import { afterEach, beforeEach, expect, jest, test } from 'bun:test';

import type { I18nContextValue } from '@/lib/i18n/react-context';
import type { NativeContext } from '../types';
import { installDom, type TestDom } from '../testing/dom';

let dom: TestDom;
let createAssistantFacts: typeof import('./assistantFacts')['createAssistantFacts'];
let IslandHub: typeof import('../islandHub')['IslandHub'];
let getDeviceInfo: typeof import('@/lib/device')['getDeviceInfo'];
let getCachedProviderLogo: typeof import('@/lib/providerLogoCache')['getCachedProviderLogo'];
let refreshProviderLogo: typeof import('@/lib/providerLogoCache')['refreshProviderLogo'];
let resetProviderLogoCache: typeof import('@/lib/providerLogoCache')['resetProviderLogoCache'];
let brandLogoResponse: () => Response = () => Response.json([]);

beforeEach(async () => {
    dom = installDom();
    const installedFetch = globalThis.fetch;
    // SAFETY: the wrapper keeps the installed fetch's signature and only diverts models.dev logo requests.
    globalThis.fetch = ((input: Request | string | URL, init?: RequestInit) => {
        const raw = input instanceof Request ? input.url : String(input);
        if (raw.includes('models.dev/logos/')) return brandLogoResponse();
        return installedFetch(input, init);
    }) as typeof fetch;
    ({ createAssistantFacts } = await import('./assistantFacts'));
    ({ IslandHub } = await import('../islandHub'));
    ({ getDeviceInfo } = await import('@/lib/device'));
    ({ getCachedProviderLogo, refreshProviderLogo, resetProviderLogoCache } = await import('@/lib/providerLogoCache'));
    resetProviderLogoCache();
    brandLogoResponse = () => Response.json([]);
});

afterEach(async () => {
    jest.useRealTimers();
    resetProviderLogoCache();
    await dom.restore();
});

// SAFETY: the facts view reads only the assistant's logo controls, which this fixture supplies.
const asContext = <T extends object>(value: T): NativeContext => value as NativeContext;

const context = (): NativeContext => {
    const i18n: I18nContextValue = {
        locale: 'en',
        direction: 'ltr',
        locales: ['en'],
        setLocale: () => undefined,
        label: (locale) => locale,
        t: (key) => key,
    };
    return asContext({
        islands: new IslandHub(),
        i18n,
        device: getDeviceInfo(),
        directory: '/project',
        sessionId: 'session',
        settings: { timeFormatPreference: 'auto' },
        assistant: {
            controls: {
                uploadedLogos: {},
                customIcons: {},
                guestLogos: new Map(),
                agentColor: () => ({ color: 'var(--primary-text)' }),
            },
        },
    });
};

test('a failed models.dev mark is retried twice before the generic icon appears', () => {
    const root = document.createElement('div');
    document.body.append(root);
    const facts = createAssistantFacts(root);
    try {
        facts.update({ modelName: 'DeepSeek V4', provider: 'acme', agentName: 'build', timestamp: null }, context());

        const mark = () => root.querySelector('img');
        const first = mark();
        expect(first?.getAttribute('src')).toBe('https://models.dev/logos/acme.svg');

        jest.useFakeTimers();
        first?.dispatchEvent(new Event('error'));
        expect(mark()).toBe(first);
        expect(root.querySelector('use')?.getAttribute('href')).toBe('#oc-brain-ai-3');
        expect(root.querySelector('span[class*="bg-current"]')).toBeNull();

        jest.advanceTimersByTime(1500);
        const second = mark();
        expect(second).not.toBe(first);
        expect(second?.getAttribute('src')).toBe('https://models.dev/logos/acme.svg');
        expect(root.querySelector('use')?.getAttribute('href')).toBe('#oc-brain-ai-3');

        second?.dispatchEvent(new Event('error'));
        jest.advanceTimersByTime(5000);
        const third = mark();
        expect(third).not.toBe(second);
        expect(third?.getAttribute('src')).toBe('https://models.dev/logos/acme.svg');
        expect(root.querySelector('use')?.getAttribute('href')).toBe('#oc-brain-ai-3');

        third?.dispatchEvent(new Event('error'));
        expect(mark()).toBeNull();
        expect(root.querySelector('use')?.getAttribute('href')).toBe('#oc-brain-ai-3');
    } finally {
        facts.dispose();
        root.remove();
    }
});

test('a cached logo paints without an image request', async () => {
    brandLogoResponse = () => new Response('<svg/>', { headers: { 'Content-Type': 'image/svg+xml' } });
    await refreshProviderLogo('https://models.dev/logos/acme.svg');

    const root = document.createElement('div');
    document.body.append(root);
    const facts = createAssistantFacts(root);
    try {
        facts.update({ modelName: 'DeepSeek V4', provider: 'acme', agentName: 'build', timestamp: null }, context());

        const probe = root.querySelector('img');
        expect(probe?.hasAttribute('hidden')).toBe(true);
        expect(probe?.getAttribute('src') ?? '').toContain('data:image/svg+xml;base64,');
        const mask = root.querySelector('span[class*="bg-current"]');
        expect(mask).not.toBeNull();
        expect(mask?.getAttribute('style') ?? '').toContain('data:image/svg+xml;base64,');

        probe?.dispatchEvent(new Event('error'));
        expect(getCachedProviderLogo('https://models.dev/logos/acme.svg')).toBeNull();
        expect(root.querySelector('img')?.getAttribute('src')).toBe('https://models.dev/logos/acme.svg');
    } finally {
        facts.dispose();
        root.remove();
    }
});

test('a retry that loads restores the mark', () => {
    const root = document.createElement('div');
    document.body.append(root);
    const facts = createAssistantFacts(root);
    try {
        facts.update({ modelName: 'DeepSeek V4', provider: 'acme', agentName: 'build', timestamp: null }, context());

        const mark = () => root.querySelector('img');
        const first = mark();
        jest.useFakeTimers();
        first?.dispatchEvent(new Event('error'));
        expect(root.querySelector('use')).not.toBeNull();
        expect(root.querySelector('span[class*="bg-current"]')).toBeNull();

        jest.advanceTimersByTime(1500);
        const retried = mark();
        expect(retried).not.toBe(first);
        expect(root.querySelector('use')).not.toBeNull();

        retried?.dispatchEvent(new Event('load'));
        expect(mark()).toBe(retried);
        expect(root.querySelector('use')).toBeNull();
        expect(root.querySelector('span[class*="bg-current"]')).not.toBeNull();
    } finally {
        facts.dispose();
        root.remove();
    }
});
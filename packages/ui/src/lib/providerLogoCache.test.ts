import { afterEach, beforeEach, describe, expect, test } from 'bun:test';

import {
    forgetCachedProviderLogo,
    getCachedProviderLogo,
    refreshProviderLogo,
    resetProviderLogoCache,
    shouldRefreshProviderLogo,
    subscribeProviderLogo,
} from './providerLogoCache';

const LOGO_URL = 'https://models.dev/logos/acme.svg';
const originalFetch = globalThis.fetch;
const defaultAnswer = () => new Response(new Blob(['<svg/>'], { type: 'image/svg+xml' }), { status: 200 });
let calls: string[] = [];
let answer: () => Response | Promise<Response> = defaultAnswer;

beforeEach(() => {
    resetProviderLogoCache();
    answer = defaultAnswer;
    calls = [];
    // SAFETY: the test supplies the global fetch shape and only records the URL before returning the canned response.
    globalThis.fetch = (async (input) => {
        calls.push(String(input));
        return answer();
    }) as typeof fetch;
});

afterEach(() => {
    globalThis.fetch = originalFetch;
    resetProviderLogoCache();
});

describe('provider logo cache', () => {
    test('stores a successful logo and notifies subscribers', async () => {
        let notified = 0;
        const unsubscribe = subscribeProviderLogo(LOGO_URL, () => { notified += 1; });

        await refreshProviderLogo(LOGO_URL);

        expect(getCachedProviderLogo(LOGO_URL)?.dataUrl.startsWith('data:image/svg+xml;base64,')).toBe(true);
        expect(notified).toBe(1);
        unsubscribe();
    });

    test('keeps the cached logo when a refresh fails', async () => {
        await refreshProviderLogo(LOGO_URL);
        const cached = getCachedProviderLogo(LOGO_URL);

        answer = () => { throw new Error('offline'); };
        await refreshProviderLogo(LOGO_URL);

        expect(getCachedProviderLogo(LOGO_URL)).toBe(cached);
    });

    test('shares one request between concurrent refreshes', async () => {
        await Promise.all([refreshProviderLogo(LOGO_URL), refreshProviderLogo(LOGO_URL)]);

        expect(calls).toEqual([LOGO_URL]);
    });

    test('does not cache a response that is not an image', async () => {
        answer = () => Response.json({ error: 'not a logo' });

        await refreshProviderLogo(LOGO_URL);

        expect(getCachedProviderLogo(LOGO_URL)).toBeNull();
    });

    test('does not cache an image over the size limit', async () => {
        answer = () => new Response(new Blob(['x'.repeat(256 * 1024 + 1)], { type: 'image/svg+xml' }), { status: 200 });

        await refreshProviderLogo(LOGO_URL);

        expect(getCachedProviderLogo(LOGO_URL)).toBeNull();
    });

    test('forgets a cached logo and notifies subscribers', async () => {
        await refreshProviderLogo(LOGO_URL);
        let notified = 0;
        const unsubscribe = subscribeProviderLogo(LOGO_URL, () => { notified += 1; });

        forgetCachedProviderLogo(LOGO_URL);

        expect(getCachedProviderLogo(LOGO_URL)).toBeNull();
        expect(notified).toBe(1);
        unsubscribe();
    });

    test('refreshes a missing or old entry only', () => {
        expect(shouldRefreshProviderLogo(null, 1_000)).toBe(true);
        expect(shouldRefreshProviderLogo({ dataUrl: 'data:image/svg+xml;base64,AA==', fetchedAt: 1_000 }, 1_001)).toBe(false);
        expect(shouldRefreshProviderLogo({ dataUrl: 'data:image/svg+xml;base64,AA==', fetchedAt: 1_000 }, 1_000 + 5 * 60 * 1000)).toBe(true);
    });
});
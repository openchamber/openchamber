import { afterEach, beforeEach, expect, jest, mock, spyOn, test } from 'bun:test';
import { setImmediate } from 'node:timers';
import { Window } from 'happy-dom';
import { getCachedProviderLogo, subscribeProviderLogo } from './providerLogoCache';

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
const urlFor = (name: string) => `https://models.dev/logos/${name}.svg`;
let browser: Window;
let release: (() => void) | undefined;
let restore: () => void;
let requestCount: number;
let answer: (signal: AbortSignal | null | undefined) => Response | Promise<Response>;

beforeEach(() => {
    browser = new Window({ url: 'http://localhost/' });
    const globals = { window: browser, document: browser.document };
    const previous = Object.keys(globals).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
    for (const [key, value] of Object.entries(globals)) {
        Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    }
    const decode = spyOn(browser.HTMLImageElement.prototype, 'decode').mockResolvedValue(undefined);
    requestCount = 0;
    const fetch = spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
        requestCount += 1;
        return answer(init?.signal);
    });
    restore = () => {
        fetch.mockRestore();
        decode.mockRestore();
        for (const [key, descriptor] of previous) {
            if (descriptor) Object.defineProperty(globalThis, key, descriptor);
            else Reflect.deleteProperty(globalThis, key);
        }
    };
});

afterEach(async () => {
    release?.();
    release = undefined;
    jest.useRealTimers();
    restore();
    await browser.close();
});

test('cuts off an oversized stream without waiting for the rest of its body', async () => {
    const cancel = mock(() => {});
    answer = () => new Response(new ReadableStream<Uint8Array>({
        start(controller) { controller.enqueue(new Uint8Array(256 * 1024 + 1)); },
        cancel,
    }), { headers: { 'content-type': 'image/png' } });
    const url = urlFor('oversize');
    release = subscribeProviderLogo(url, () => {});
    await settle();
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(getCachedProviderLogo(url)).toBeNull();
});

test('aborts a stalled fetch at its deadline and retries', async () => {
    jest.useFakeTimers();
    let firstSignal: AbortSignal | null | undefined;
    answer = (signal) => {
        firstSignal = signal;
        return new Promise((_resolve, reject) => {
            signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
        });
    };
    const url = urlFor('timeout');
    release = subscribeProviderLogo(url, () => {});
    jest.advanceTimersByTime(8_000);
    await settle();
    expect(firstSignal?.aborted).toBe(true);
    expect(getCachedProviderLogo(url)).toBeNull();

    answer = () => new Response('recovered', { headers: { 'content-type': 'image/png' } });
    jest.advanceTimersByTime(1_500);
    await settle();
    expect(requestCount).toBe(2);
    expect(getCachedProviderLogo(url)).toBe(`data:image/png;base64,${btoa('recovered')}`);
});

test('fresh demand after exhaustion recovers the original subscriber without polling', async () => {
    jest.useFakeTimers();
    let now = Date.now();
    const clock = spyOn(Date, 'now').mockImplementation(() => now);
    const url = urlFor('new-demand');
    const original = mock(() => {});
    const releases: Array<() => void> = [];
    try {
        answer = () => new Response(null, { status: 503 });
        releases.push(subscribeProviderLogo(url, original));
        await settle();
        for (const delay of [1_500, 5_000, 30_000]) {
            now += delay;
            jest.advanceTimersByTime(delay);
            await settle();
        }
        expect(requestCount).toBe(4);
        expect(original).not.toHaveBeenCalled();

        answer = () => new Response('recovered', { headers: { 'content-type': 'image/png' } });
        releases.push(subscribeProviderLogo(url, () => {}));
        await settle();
        expect(requestCount).toBe(4);

        now += 30_000;
        jest.advanceTimersByTime(30_000);
        await settle();
        expect(requestCount).toBe(4);

        const second = mock(() => {});
        const third = mock(() => {});
        releases.push(subscribeProviderLogo(url, second), subscribeProviderLogo(url, third));
        await settle();
        expect(requestCount).toBe(5);
        expect(getCachedProviderLogo(url)).toBe(`data:image/png;base64,${btoa('recovered')}`);
        expect(original).toHaveBeenCalledTimes(1);
        expect(second).toHaveBeenCalledTimes(1);
        expect(third).toHaveBeenCalledTimes(1);
    } finally {
        for (const unsubscribe of releases) unsubscribe();
        clock.mockRestore();
    }
});

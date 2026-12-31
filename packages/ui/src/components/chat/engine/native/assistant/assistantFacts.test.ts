import { afterEach, beforeEach, expect, jest, spyOn, test } from 'bun:test';
import { setImmediate } from 'node:timers';

import type { I18nContextValue } from '@/lib/i18n/react-context';
import type { NativeContext } from '../types';
import { installDom, type TestDom } from '../testing/dom';

let dom: TestDom;
let createAssistantFacts: typeof import('./assistantFacts')['createAssistantFacts'];
let IslandHub: typeof import('../islandHub')['IslandHub'];
let getDeviceInfo: typeof import('@/lib/device')['getDeviceInfo'];
let logoStatus = 503;
let requests = 0;
let restoreDecode: () => void;
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

beforeEach(async () => {
    logoStatus = 503;
    requests = 0;
    dom = installDom(async (input) => {
        const url = input instanceof Request ? input.url : String(input);
        if (url === 'https://models.dev/logos/native-retry.svg') {
            requests += 1;
            return new Response(logoStatus === 200 ? 'decoded mark' : null, {
                status: logoStatus,
                headers: { 'content-type': 'image/png' },
            });
        }
        if (new URL(url, 'http://localhost').pathname.endsWith('/location')) {
            return Response.json({ directory: '/project', project: { directory: '/project' } });
        }
        return Response.json([]);
    });
    const decode = spyOn(dom.window.HTMLImageElement.prototype, 'decode').mockResolvedValue(undefined);
    restoreDecode = () => decode.mockRestore();
    ({ createAssistantFacts } = await import('./assistantFacts'));
    ({ IslandHub } = await import('../islandHub'));
    ({ getDeviceInfo } = await import('@/lib/device'));
});

afterEach(async () => {
    jest.useRealTimers();
    restoreDecode();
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
        agents: [{ name: 'build', displayName: 'Race Engineer', native: true }],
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

test('a mounted native footer recovers after the initial retries fail', async () => {
    jest.useFakeTimers();
    const root = document.createElement('div');
    document.body.append(root);
    const facts = createAssistantFacts(root);
    const mark = () => root.querySelector('span[class*="bg-current"]');
    const expectFallback = () => {
        expect(mark()).toBeNull();
        expect(root.querySelector('use')?.getAttribute('href')).toBe('#oc-brain-ai-3');
    };
    try {
        facts.update({ modelName: 'Test model', provider: 'native-retry', agentName: 'build', timestamp: null }, context());
        await settle();
        expectFallback();
        for (const delay of [1_500, 5_000]) {
            jest.advanceTimersByTime(delay);
            await settle();
            expectFallback();
        }
        expect(requests).toBe(3);

        logoStatus = 200;
        jest.advanceTimersByTime(30_000);
        await settle();
        expect(requests).toBe(4);
        expect(mark()?.getAttribute('style')).toContain(`data:image/png;base64,${btoa('decoded mark')}`);
        expect(root.querySelector('use')).toBeNull();
    } finally {
        facts.dispose();
        root.remove();
    }
});

test('the footer names the agent the way the composer does, not by its runtime id', async () => {
    const root = document.createElement('div');
    document.body.append(root);
    const facts = createAssistantFacts(root);
    const agentText = () => root.querySelector('[data-fact-priority="1"]')?.textContent;
    try {
        facts.update({ provider: 'native-retry', agentName: 'build', timestamp: null }, context());
        await settle();
        expect(agentText()).toContain('Race Engineer');

        facts.update({ provider: 'native-retry', agentName: 'plan', timestamp: null }, context());
        await settle();
        expect(agentText()).toContain('plan');

        facts.update({ provider: 'native-retry', agentName: 'incident', timestamp: null }, context());
        await settle();
        expect(agentText()).toContain('incident');
    } finally {
        facts.dispose();
        root.remove();
    }
});

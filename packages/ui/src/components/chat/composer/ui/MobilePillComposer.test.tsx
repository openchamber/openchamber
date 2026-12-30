import React, { act } from 'react';
import { Window } from 'happy-dom';
import { describe, expect, test } from 'bun:test';
import { createRoot } from 'react-dom/client';

import { OpenCode } from '@opencode/client';
import { SyncProvider } from '@/sync/sync-context';
import { ThemeSystemProvider } from '@/contexts/ThemeSystemContext';
import { I18nProvider } from '@/lib/i18n';
import { useConfigStore } from '@/stores/useConfigStore';
import { useMessageQueueStore, type FollowUpBehavior } from '@/stores/messageQueueStore';
import { useConnectionRecoveryStore } from '@/components/connection/connectionRecovery';

import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import type { Session } from '@/lib/opencode/model';

import { MobilePillComposer } from './MobilePillComposer';

const session = (idle: number | undefined): Session => ({
    id: 'session-1', projectID: 'project', directory: '/fixture', title: 'Fix login', cost: 0, time: { created: 1, updated: 1, idle },
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
});

const renderPill = async (options: { hasContent: boolean; newSessionDraftOpen: boolean; canAbort?: boolean; canQueueFollowUp?: boolean; dictationEnabled?: boolean; followUpBehavior?: FollowUpBehavior; offline?: boolean; turnEnded?: boolean; modelLineMayRest?: boolean; onAlternateAction?: () => void; tap?: string }) => {
    const win = new Window({ url: 'http://localhost' });
    Object.defineProperty(win.navigator, 'mediaDevices', {
        value: { getUserMedia: () => Promise.resolve() },
        configurable: true,
    });
    // @ts-expect-error test mock
    win.AudioContext = class {} as unknown as typeof AudioContext;
    useConfigStore.setState({ dictationEnabled: options.dictationEnabled ?? true });
    useMessageQueueStore.setState({ followUpBehavior: options.followUpBehavior ?? 'queue' });
    const { entityById } = useGlobalSessionsStore.getState();
    useGlobalSessionsStore.setState({ entityById: new Map([['session-1', session(options.turnEnded ? 2 : undefined)]]) });
    const values = { window: win, document: win.document, navigator: win.navigator, localStorage: win.localStorage, IS_REACT_ACT_ENVIRONMENT: true };
    const previous = new Map(Object.keys(values).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
    for (const [key, value] of Object.entries(values)) Object.defineProperty(globalThis, key, { configurable: true, value });
    const container = document.createElement('div');
    const root = createRoot(container);
    let primaryActions = 0;
    const { actionsUnavailable } = useConnectionRecoveryStore.getState();
    useConnectionRecoveryStore.setState({ actionsUnavailable: options.offline ?? false });
    try {
        await act(async () => root.render(
        <SyncProvider directory="/fixture" sdk={OpenCode.make({ baseUrl: "http://opencode.test", fetch: async () => new Response("[]", { headers: { "content-type": "application/json" } }) })}>
        <ThemeSystemProvider>
        <I18nProvider>
            <MobilePillComposer
                message={options.hasContent ? 'Draft message' : ''}
                sessionId={options.newSessionDraftOpen ? null : 'session-1'}
                newSessionDraftOpen={options.newSessionDraftOpen}
                hasContent={options.hasContent}
                isVSCode={false}
                canAbort={options.canAbort ?? false}
                canQueueFollowUp={options.canQueueFollowUp ?? options.canAbort ?? false}
                footerIconButtonClass="icon-button"
                iconSizeClass="icon-size"
                sendIconSizeClass="send-icon-size"
                stopIconSizeClass="stop-icon-size"
                modelLine={<p>Opus, high, Build</p>}
                modelLineMayRest={options.modelLineMayRest}
                onExpand={() => {}}
                onPrimaryAction={() => { primaryActions += 1; }}
                onAlternateAction={options.onAlternateAction}
                onPickLocalFiles={() => {}}
                onOpenGitHubPicker={() => {}}
                onOpenAttachSheet={() => {}}
                onStartDictation={() => {}}
                onAbort={() => {}}
            />
        </I18nProvider>
        </ThemeSystemProvider>
        </SyncProvider>));
        if (options.hasContent) {
            // While a turn runs the follow-up action takes the same path as an
            // idle send; the composer decides there whether to queue or steer.
            const label = options.offline ? 'Reconnect to send' : options.canAbort && (options.followUpBehavior ?? 'queue') === 'queue' ? 'Queue message' : 'Send message';
            const action = container.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`);
            expect(action).not.toBeNull();
            await act(async () => { action?.click(); });
            expect(action?.disabled).toBe(options.offline ?? false);
            expect(primaryActions).toBe(options.offline ? 0 : 1);
        }
        if (options.tap) {
            const second = container.querySelector<HTMLButtonElement>(`[aria-label="${options.tap}"]`);
            expect(second).not.toBeNull();
            await act(async () => { second?.click(); });
            expect(primaryActions).toBe(1);
        }
        return container.innerHTML;
    } finally {
        await act(async () => root.unmount());
        useConnectionRecoveryStore.setState({ actionsUnavailable });
        useGlobalSessionsStore.setState({ entityById });
        for (const [key, descriptor] of previous) {
            if (descriptor) Object.defineProperty(globalThis, key, descriptor);
            else Reflect.deleteProperty(globalThis, key);
        }
        await win.happyDOM.close();
    }
};

describe('MobilePillComposer', () => {
    test('a confirmed outage does not advertise queueing the visible draft', async () => {
        const markup = await renderPill({ hasContent: true, newSessionDraftOpen: false, canAbort: true, offline: true });
        expect(markup).toContain('Draft message');
        expect(markup).not.toContain('aria-label="Queue message"');
        expect(markup).not.toContain('#oc-time');
        expect(markup).toContain('#oc-arrow-up');
    });

    test('uses the inline action to send content while the session is idle', async () => {
        const markup = await renderPill({ hasContent: true, newSessionDraftOpen: false });

        expect(markup).toContain('aria-label="Send message"');
        expect(markup).not.toContain('aria-label="Queue message"');
        expect(markup).toContain('#oc-arrow-up');
    });

    test('a draft typed during a run makes the disc Send, which queues, with a bare Stop before it: a phone has no Escape', async () => {
        const markup = await renderPill({ hasContent: true, newSessionDraftOpen: false, canAbort: true });

        expect(markup).toContain('aria-label="Queue message"');
        expect(markup).not.toContain('aria-label="Send message"');
        expect(markup).toContain('#oc-time');
        const mic = markup.indexOf('aria-label="Start dictation"');
        const stop = markup.indexOf('aria-label="Stop generating"');
        const queue = markup.indexOf('aria-label="Queue message"');
        expect(mic).toBeLessThan(stop);
        expect(stop).toBeLessThan(queue);
        // One disc: Send's. Stop beside it is a bare icon.
        expect(markup.match(/oc-action-disc/g)).toHaveLength(1);
    });

    test('the same disc sends when follow-ups steer', async () => {
        const markup = await renderPill({ hasContent: true, newSessionDraftOpen: false, canAbort: true, followUpBehavior: 'steer' });

        expect(markup).toContain('aria-label="Send message"');
        expect(markup).not.toContain('aria-label="Queue message"');
        expect(markup).toContain('aria-label="Stop generating"');
        expect(markup).toContain('#oc-arrow-up');
    });

    for (const { followUpBehavior, tap, main } of [
        { followUpBehavior: 'queue', tap: 'Send now', main: 'Queue message' },
        { followUpBehavior: 'steer', tap: 'Send after the current reply', main: 'Send message' },
    ] as const) {
        test(`under ${followUpBehavior} the closed box offers "${tap}" between Stop and the main button`, async () => {
            let alternateActions = 0;
            const markup = await renderPill({
                hasContent: true, newSessionDraftOpen: false, canAbort: true, followUpBehavior, tap,
                onAlternateAction: () => { alternateActions += 1; },
            });
            expect(alternateActions).toBe(1);
            const labels = [...markup.matchAll(/<button[^>]*? aria-label="([^"]*)"/g)].map((match) => match[1]);
            expect(labels.slice(-3)).toEqual(['Stop generating', tap, main]);
        });
    }

    test('the closed box has no second button in an outage or without a draft to send', async () => {
        const running = { newSessionDraftOpen: false, canAbort: true, onAlternateAction: () => {} };
        expect(await renderPill({ ...running, hasContent: true, offline: true })).not.toContain('aria-label="Send now"');
        expect(await renderPill({ ...running, hasContent: false })).not.toContain('aria-label="Send now"');
    });

    test('a running composer that cannot queue keeps the send arrow', async () => {
        const markup = await renderPill({ hasContent: true, newSessionDraftOpen: false, canAbort: true, canQueueFollowUp: false });
        expect(markup).toContain('#oc-arrow-up');
    });

    test('a run with an empty input shows Stop in the disc', async () => {
        const markup = await renderPill({ hasContent: false, newSessionDraftOpen: false, canAbort: true });

        expect(markup).toContain('aria-label="Stop generating"');
        expect(markup.match(/oc-action-disc/g)).toHaveLength(1);
    });

    test('uses the inline send action for content in a new-session draft', async () => {
        const markup = await renderPill({ hasContent: true, newSessionDraftOpen: true });

        expect(markup).toContain('aria-label="Send message"');
        expect(markup).not.toContain('aria-label="Queue message"');
    });

    test('shows neither send nor queue for an empty existing session', async () => {
        const markup = await renderPill({ hasContent: false, newSessionDraftOpen: false });

        expect(markup).not.toContain('aria-label="Queue message"');
        expect(markup).not.toContain('aria-label="Send message"');
    });

    test('shows neither send nor queue for an empty new-session draft', async () => {
        const markup = await renderPill({ hasContent: false, newSessionDraftOpen: true });

        expect(markup).not.toContain('aria-label="Queue message"');
        expect(markup).not.toContain('aria-label="Send message"');
    });

    test('keeps only abort while a session runs without content', async () => {
        const markup = await renderPill({ hasContent: false, newSessionDraftOpen: false, canAbort: true });

        expect(markup).toContain('aria-label="Stop generating"');
        expect(markup).not.toContain('aria-label="Queue message"');
        expect(markup).not.toContain('aria-label="Send message"');
    });

    test('hides the model line of a chat whose turn ended, only where the composer lets it rest', async () => {
        const idle = { hasContent: false, newSessionDraftOpen: false };
        expect(await renderPill({ ...idle, turnEnded: true, modelLineMayRest: true })).not.toContain('Opus, high, Build');
        expect(await renderPill({ ...idle, turnEnded: true })).toContain('Opus, high, Build');
        expect(await renderPill({ ...idle, turnEnded: false, modelLineMayRest: true })).toContain('Opus, high, Build');
    });

    test('renders the mic button when dictation is enabled and supported', async () => {
        const markup = await renderPill({ hasContent: false, newSessionDraftOpen: false, dictationEnabled: true });

        expect(markup).toContain('aria-label="Start dictation"');
    });

    test('hides the mic button when dictation is disabled', async () => {
        const markup = await renderPill({ hasContent: false, newSessionDraftOpen: false, dictationEnabled: false });

        expect(markup).not.toContain('aria-label="Start dictation"');
    });
});

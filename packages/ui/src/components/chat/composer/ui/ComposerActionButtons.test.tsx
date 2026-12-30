import React, { act } from 'react';
import { Window } from 'happy-dom';
import { describe, expect, test } from 'bun:test';
import { createRoot } from 'react-dom/client';

import { useConnectionRecoveryStore } from '@/components/connection/connectionRecovery';
import { ThemeSystemProvider } from '@/contexts/ThemeSystemContext';
import { I18nProvider } from '@/lib/i18n';
import { useMessageQueueStore, type FollowUpBehavior } from '@/stores/messageQueueStore';

import { abortShortcutReachesComposer, type ComposerAbortSurface } from '../state/abortShortcutReach';
import { ComposerActionButtons } from './ComposerActionButtons';

type RenderOptions = {
    canSend?: boolean;
    canAbort?: boolean;
    canQueueFollowUp?: boolean;
    hasContent?: boolean;
    followUpBehavior?: FollowUpBehavior;
    footerIconButtonClass?: string;
    isMobile?: boolean;
    /** Whether double Escape reaches this composer (abortShortcutReach); on by default. */
    escapeStops?: boolean;
    /** Clicks the only button and counts what it did. */
    click?: boolean;
    clickLabel?: string;
    alternate?: boolean;
    offline?: boolean;
};

// Renders the control in a desktop footer and reports its buttons.
const renderActions = async (options: RenderOptions) => {
    const win = new Window({ url: 'http://localhost' });
    const values = { window: win, document: win.document, navigator: win.navigator, localStorage: win.localStorage, IS_REACT_ACT_ENVIRONMENT: true };
    const previous = new Map(Object.keys(values).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
    for (const [key, value] of Object.entries(values)) Object.defineProperty(globalThis, key, { configurable: true, value });
    useMessageQueueStore.setState({ followUpBehavior: options.followUpBehavior ?? 'queue' });
    const { actionsUnavailable } = useConnectionRecoveryStore.getState();
    useConnectionRecoveryStore.setState({ actionsUnavailable: options.offline ?? false });
    const container = document.createElement('div');
    const root = createRoot(container);
    let primaryActions = 0;
    let alternateActions = 0;
    let aborts = 0;
    try {
        await act(async () => root.render(
            <ThemeSystemProvider>
            <I18nProvider>
                <ComposerActionButtons
                    isMobile={options.isMobile ?? false}
                    footerIconButtonClass={options.footerIconButtonClass ?? 'h-6 w-6'}
                    sendIconSizeClass="send-icon-size"
                    stopIconSizeClass="stop-icon-size"
                    canSend={options.canSend ?? true}
                    canAbort={options.canAbort ?? false}
                    canQueueFollowUp={options.canQueueFollowUp ?? options.canAbort ?? false}
                    hasContent={options.hasContent ?? true}
                    currentSessionId="session-1"
                    newSessionDraftOpen={false}
                    onPrimaryAction={() => { primaryActions += 1; }}
                    onAlternateAction={options.alternate ? () => { alternateActions += 1; } : undefined}
                    onAbort={() => { aborts += 1; }}
                    escapeStops={options.escapeStops ?? true}
                />
            </I18nProvider>
            </ThemeSystemProvider>));
        const buttons = [...container.querySelectorAll('button')];
        const result = buttons.map((button) => ({
            label: button.getAttribute('aria-label'),
            type: button.getAttribute('type'),
            disabled: button.disabled,
            classes: button.className.split(/\s+/),
            disc: button.querySelector('.oc-action-disc'),
            discIdle: button.querySelector('.oc-action-disc')?.hasAttribute('data-idle') ?? null,
            markup: button.outerHTML,
        }));
        if (options.click) await act(async () => { buttons[0]?.click(); });
        if (options.clickLabel) {
            const target = buttons.find((button) => button.getAttribute('aria-label') === options.clickLabel);
            await act(async () => { target?.click(); });
        }
        return { buttons: result, primaryActions, alternateActions, aborts };
    } finally {
        await act(async () => root.unmount());
        useConnectionRecoveryStore.setState({ actionsUnavailable });
        for (const [key, descriptor] of previous) {
            if (descriptor) Object.defineProperty(globalThis, key, descriptor);
            else Reflect.deleteProperty(globalThis, key);
        }
        await win.happyDOM.close();
    }
};

const sizes = (classes: string[]) => classes.filter((name) => /^[hw]-/.test(name)).sort();

describe('ComposerActionButtons', () => {
    test('a draft typed during a run turns the one disc into Send, which queues when follow-ups queue', async () => {
        const { buttons, primaryActions, aborts } = await renderActions({ canAbort: true, followUpBehavior: 'queue', click: true });

        expect(buttons).toHaveLength(1);
        expect(buttons[0]?.label).toBe('Queue message');
        expect(buttons[0]?.type).toBe('button');
        expect(buttons[0]?.markup).toContain('#oc-time');
        expect(primaryActions).toBe(1);
        expect(aborts).toBe(0);
    });

    test('the same disc steers when follow-ups steer', async () => {
        const { buttons, primaryActions } = await renderActions({ canAbort: true, followUpBehavior: 'steer', click: true });

        expect(buttons).toHaveLength(1);
        expect(buttons[0]?.label).toBe('Send message');
        expect(buttons[0]?.markup).toContain('#oc-arrow-up');
        expect(primaryActions).toBe(1);
    });

    test('a draft that cannot be sent yet disables the disc during a run too', async () => {
        const { buttons, primaryActions } = await renderActions({ canAbort: true, canSend: false, click: true });
        expect(buttons[0]?.disabled).toBe(true);
        expect(primaryActions).toBe(0);
    });

    test('a running composer that cannot queue keeps the send arrow', async () => {
        const { buttons } = await renderActions({ canAbort: true, canQueueFollowUp: false });
        expect(buttons[0]?.markup).toContain('#oc-arrow-up');
    });

    test('a run with an empty input shows Stop in the disc', async () => {
        const { buttons, aborts, primaryActions } = await renderActions({ canAbort: true, hasContent: false, click: true });

        expect(buttons).toHaveLength(1);
        expect(buttons[0]?.label).toBe('Stop generating');
        expect(buttons[0]?.discIdle).toBe(true);
        expect(aborts).toBe(1);
        expect(primaryActions).toBe(0);
    });

    test('with something to send the disc is the full one; with nothing it is the quiet one', async () => {
        const enabled = (await renderActions({ canSend: true })).buttons[0];
        expect(enabled?.disabled).toBe(false);
        expect(enabled?.disc).not.toBeNull();
        expect(enabled?.discIdle).toBe(false);
        expect(enabled?.markup).toContain('#oc-arrow-up');
        expect(enabled?.markup).not.toContain('text-primary');

        const disabled = (await renderActions({ canSend: false, hasContent: false })).buttons[0];
        expect(disabled?.disabled).toBe(true);
        expect(disabled?.discIdle).toBe(true);
        expect(disabled?.markup).not.toContain('opacity-');
    });

    test('Send, its follow-up and Stop share one 28px slot on desktop, whatever size the footer\'s other buttons have', async () => {
        for (const footerIconButtonClass of ['h-6 w-6', 'h-5 w-5']) {
            const states: RenderOptions[] = [
                { canAbort: false },
                { canAbort: true, hasContent: true },
                { canAbort: true, hasContent: false },
            ];
            for (const state of states) {
                const { buttons } = await renderActions({ ...state, footerIconButtonClass });
                expect(buttons).toHaveLength(1);
                expect(sizes(buttons[0]?.classes ?? [])).toEqual(['h-7', 'w-7']);
            }
        }
    });

    const phoneFollowUp: RenderOptions = { isMobile: true, canAbort: true, alternate: true, escapeStops: false };

    for (const { followUpBehavior, alternate, icon, main } of [
        { followUpBehavior: 'queue', alternate: 'Send now', icon: '#oc-arrow-up', main: 'Queue message' },
        { followUpBehavior: 'steer', alternate: 'Send after the current reply', icon: '#oc-time', main: 'Send message' },
    ] as const) {
        test(`on a phone under ${followUpBehavior}, "${alternate}" beside the main button does the opposite and only that`, async () => {
            const tapped = await renderActions({ ...phoneFollowUp, followUpBehavior, clickLabel: alternate });
            expect(tapped.buttons.map((button) => button.label)).toEqual(['Stop generating', alternate, main]);
            expect(tapped.buttons[1]?.markup).toContain(icon);
            expect(tapped).toMatchObject({ alternateActions: 1, primaryActions: 0, aborts: 0 });

            const tappedMain = await renderActions({ ...phoneFollowUp, followUpBehavior, clickLabel: main });
            expect(tappedMain).toMatchObject({ alternateActions: 0, primaryActions: 1, aborts: 0 });
        });
    }

    test('the phone\'s second button is disabled with the main one while the draft cannot be sent yet', async () => {
        const { buttons, alternateActions } = await renderActions({ ...phoneFollowUp, canSend: false, clickLabel: 'Send now' });
        expect(buttons.map((button) => [button.label, button.disabled])).toEqual([
            ['Stop generating', false], ['Send now', true], ['Queue message', true],
        ]);
        expect(alternateActions).toBe(0);
    });

    test('an outage leaves the phone only its disabled main button and Stop', async () => {
        const { buttons } = await renderActions({ ...phoneFollowUp, offline: true });
        expect(buttons.map((button) => button.label)).toEqual(['Reconnect to stop', 'Reconnect to send']);
    });

    // Every surface kind, running with a draft typed: the run stays stoppable
    // with the draft intact, through a wired double Escape (named in the Send
    // tooltip) or a visible Stop beside Send, and Send's disc keeps its slot.
    const surfaces: { name: string; surface: ComposerAbortSurface; touch: boolean; isMobile: boolean }[] = [
        { name: 'main desktop', surface: 'main', touch: false, isMobile: false },
        { name: 'Mini Chat', surface: 'mini-chat', touch: false, isMobile: false },
        { name: 'BTW', surface: 'btw', touch: false, isMobile: false },
        { name: 'touch-only desktop', surface: 'main', touch: true, isMobile: false },
        { name: 'phone', surface: 'main', touch: true, isMobile: true },
        { name: 'a surface not wired yet', surface: 'unknown', touch: false, isMobile: false },
    ];
    for (const kind of surfaces) {
        test(`running with a draft on ${kind.name}: stoppable with the draft kept`, async () => {
            const escapeStops = abortShortcutReachesComposer({ surface: kind.surface, touch: kind.touch });
            const { buttons } = await renderActions({ canAbort: true, hasContent: true, escapeStops, isMobile: kind.isMobile });
            const labels = buttons.map((button) => button.label);
            const send = buttons.find((button) => button.disc);
            expect(send?.label).toBe('Queue message');
            if (escapeStops) {
                expect(['main', 'mini-chat']).toContain(kind.surface);
                expect(labels).toEqual(['Queue message']);
            } else {
                // A bare Stop just before the disc, at the footer's icon size.
                expect(labels).toEqual(['Stop generating', 'Queue message']);
                expect(buttons[0]?.disc).toBeNull();
            }
        });
    }
});

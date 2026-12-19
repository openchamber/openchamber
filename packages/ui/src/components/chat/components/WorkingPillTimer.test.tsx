import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { I18nProvider } from '@/lib/i18n';
import { useSessionDisplayStore } from '@/stores/useSessionDisplayStore';
import { useSessionActivityTimingStore } from '@/sync/session-activity-timing';
import { WorkingPillTimer } from './WorkingPillTimer';

describe('WorkingPillTimer', () => {
    let windowInstance: Window;
    let host: HTMLDivElement;
    let root: Root;
    let initialAnimated: boolean;
    let globalDescriptors: Map<string, PropertyDescriptor | undefined>;

    const globalNames = ['window', 'document', 'HTMLElement', 'Element', 'Node', 'IS_REACT_ACT_ENVIRONMENT'];

    beforeEach(() => {
        windowInstance = new Window();
        initialAnimated = useSessionDisplayStore.getState().animatedActivityIndicators;
        globalDescriptors = new Map(globalNames.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
        Object.assign(globalThis, {
            window: windowInstance,
            document: windowInstance.document,
            HTMLElement: windowInstance.HTMLElement,
            Element: windowInstance.Element,
            Node: windowInstance.Node,
            IS_REACT_ACT_ENVIRONMENT: true,
        });
        host = document.createElement('div');
        document.body.append(host);
        root = createRoot(host);
        useSessionActivityTimingStore.setState({ startedAt: new Map([['s1', Date.now() - 83_000]]), settledMs: new Map() });
    });

    afterEach(async () => {
        try {
            await act(async () => root.unmount());
        } finally {
            useSessionDisplayStore.setState({ animatedActivityIndicators: initialAnimated });
            useSessionActivityTimingStore.setState({ startedAt: new Map(), settledMs: new Map() });
            windowInstance.close();
            for (const [name, descriptor] of globalDescriptors) {
                if (descriptor) Object.defineProperty(globalThis, name, descriptor);
                else Reflect.deleteProperty(globalThis, name);
            }
        }
    });

    const render = () => act(async () => root.render(<I18nProvider><WorkingPillTimer sessionId="s1" /></I18nProvider>));

    test('shows how long the running turn has lasted while animated indicators are on', async () => {
        useSessionDisplayStore.setState({ animatedActivityIndicators: true });
        await render();
        expect(host.textContent).toBe('1m 23s');
    });

    test('shows nothing while animated indicators are off', async () => {
        useSessionDisplayStore.setState({ animatedActivityIndicators: false });
        await render();
        expect(host.textContent).toBe('');
    });
});

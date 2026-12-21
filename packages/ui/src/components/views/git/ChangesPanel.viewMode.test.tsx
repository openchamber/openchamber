import React, { act } from 'react';
import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';

test('change rows follow the Changes view setting between flat and tree', async () => {
    const dom = new Window({ url: 'http://localhost' });
    dom.happyDOM.setWindowSize({ width: 1280, height: 800 });
    const originals = new Map<string, PropertyDescriptor | undefined>();
    const globals = {
        window: dom, document: dom.document, navigator: dom.navigator, location: dom.location, localStorage: dom.localStorage,
        Element: dom.Element, HTMLElement: dom.HTMLElement, Node: dom.Node, Event: dom.Event,
        MutationObserver: dom.MutationObserver, ResizeObserver: dom.ResizeObserver,
        getComputedStyle: dom.getComputedStyle.bind(dom), requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
        cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom), IS_REACT_ACT_ENVIRONMENT: true,
    };
    for (const [name, value] of Object.entries(globals)) {
        originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
        Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
    }

    const host = document.createElement('div');
    document.body.appendChild(host);
    const { createRoot } = await import('react-dom/client');
    const { useUIStore } = await import('@/stores/useUIStore');
    const root = createRoot(host);
    try {
        const { ChangesPanel } = await import('./ChangesPanel');
        const { I18nProvider } = await import('@/lib/i18n');

        const entries = [
            { path: 'src/a/first.ts', index: ' ', working_dir: 'M' },
            { path: 'src/b/second.ts', index: ' ', working_dir: 'M' },
            { path: 'src/root.ts', index: ' ', working_dir: 'M' },
        ];
        const noop = () => {};
        const toggled: string[] = [];
        const viewed: string[] = [];
        const Panel = () => (
            <I18nProvider><ChangesPanel
                groups={[{
                    id: 'working', title: 'Changes', entries, statsScope: 'working', actionSymbol: '+', actionAllLabel: 'Stage all',
                    getActionLabel: () => 'Stage', onActionFile: noop, onActionAll: noop, onRevertFile: noop,
                    onViewDiff: (path) => { viewed.push(path); },
                    review: { isReviewed: (path) => path === 'src/a/first.ts', onToggle: (path) => { toggled.push(path); } },
                }]}
                diffStats={undefined}
                revertingPaths={new Set()}
                memoryKey="changes:view-mode:/repo"
                memoryReady
            /></I18nProvider>
        );
        const directoryRow = () => host.querySelector('button[aria-label="Collapse directory src"], button[aria-label="Expand directory src"]');

        useUIStore.getState().setGitChangesViewMode('flat');
        await act(async () => root.render(<Panel />));
        expect(directoryRow()).toBeNull();
        expect(host.textContent).toContain('src/a/first.ts');

        const reviewButtons = [...host.querySelectorAll<HTMLElement>('button[aria-pressed]')];
        expect(reviewButtons.map((button) => button.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false']);
        await act(async () => reviewButtons[1]?.click());
        expect(toggled).toEqual(['src/b/second.ts']);
        expect(viewed).toEqual([]);

        await act(async () => useUIStore.getState().setGitChangesViewMode('tree'));
        expect(directoryRow()).not.toBeNull();
        expect(host.textContent).not.toContain('src/a/first.ts');
    } finally {
        await act(async () => root.unmount());
        useUIStore.setState(useUIStore.getInitialState(), true);
        for (const [name, descriptor] of originals) {
            if (descriptor) Object.defineProperty(globalThis, name, descriptor);
            else Reflect.deleteProperty(globalThis, name);
        }
        await dom.happyDOM.close();
    }
});

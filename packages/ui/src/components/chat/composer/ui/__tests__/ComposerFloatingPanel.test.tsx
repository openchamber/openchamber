import React, { act } from 'react';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

const rendererWindow = new Window();
const rendererGlobals = ['window', 'document'] as const;
const previousRendererGlobals = rendererGlobals.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
Object.defineProperty(globalThis, 'window', { value: rendererWindow, configurable: true, writable: true });
Object.defineProperty(globalThis, 'document', { value: rendererWindow.document, configurable: true, writable: true });
const { createRoot } = await import('react-dom/client');
for (const [name, descriptor] of previousRendererGlobals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
}
rendererWindow.close();

const { ComposerFloatingPanel } = await import('../ComposerFloatingPanel');
const { publishFloatingPanelClearance, registerComposerInsetReader } = await import('../../state/composerInsetReaders');

const DOM_GLOBAL_NAMES = ['window', 'document', 'navigator', 'Node', 'Element', 'HTMLElement', 'Event', 'CustomEvent', 'ResizeObserver', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame', 'IS_REACT_ACT_ENVIRONMENT'] as const;

describe('composer floating panel', () => {
    let happyWindow: Window;
    let restoreGlobals: () => void;
    let column: HTMLElement;
    let spacer: HTMLElement;
    let host: HTMLElement;
    let root: ReturnType<typeof createRoot>;
    let releaseSpacer: (() => void) | undefined;
    let panelHeights: Map<string, number>;
    let resizeRecords: Array<{ callback: ResizeObserverCallback; targets: Set<Element>; observer: ResizeObserver }>;
    let originalGetBoundingClientRect: HTMLElement['getBoundingClientRect'];

    const renderPanels = async (keys: string[]) => {
        await act(async () => {
            root.render(<>{keys.map((key) => (
                <ComposerFloatingPanel key={key} header={key} ariaLabel={key} compact={key === 'Collapsed'} />
            ))}</>);
        });
    };

    const notifyResize = async (target: Element) => {
        await act(async () => {
            for (const record of resizeRecords) {
                if (record.targets.has(target)) record.callback([], record.observer);
            }
        });
    };

    beforeEach(() => {
        happyWindow = new Window({ url: 'http://localhost' });
        const previous = DOM_GLOBAL_NAMES.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
        const values = {
            window: happyWindow,
            document: happyWindow.document,
            navigator: happyWindow.navigator,
            Node: happyWindow.Node,
            Element: happyWindow.Element,
            HTMLElement: happyWindow.HTMLElement,
            Event: happyWindow.Event,
            CustomEvent: happyWindow.CustomEvent,
            ResizeObserver: happyWindow.ResizeObserver,
            getComputedStyle: happyWindow.getComputedStyle.bind(happyWindow),
            requestAnimationFrame: happyWindow.requestAnimationFrame.bind(happyWindow),
            cancelAnimationFrame: happyWindow.cancelAnimationFrame.bind(happyWindow),
            IS_REACT_ACT_ENVIRONMENT: true,
        };
        for (const name of DOM_GLOBAL_NAMES) Object.defineProperty(globalThis, name, { value: values[name], configurable: true, writable: true });
        restoreGlobals = () => {
            for (const [name, descriptor] of previous) {
                if (descriptor) Object.defineProperty(globalThis, name, descriptor);
                else Reflect.deleteProperty(globalThis, name);
            }
        };
        column = document.createElement('div');
        column.setAttribute('data-composer-bound', '');
        spacer = document.createElement('div');
        host = document.createElement('div');
        column.append(spacer, host);
        document.body.append(column);
        releaseSpacer = registerComposerInsetReader(spacer);
        root = createRoot(host);
        panelHeights = new Map();
        resizeRecords = [];
        class TestResizeObserver implements ResizeObserver {
            private readonly targets = new Set<Element>();
            constructor(callback: ResizeObserverCallback) {
                resizeRecords.push({ callback, targets: this.targets, observer: this });
            }
            observe(target: Element) { this.targets.add(target); }
            unobserve(target: Element) { this.targets.delete(target); }
            disconnect() { this.targets.clear(); }
        }
        Object.defineProperty(globalThis, 'ResizeObserver', { value: TestResizeObserver, configurable: true, writable: true });
        originalGetBoundingClientRect = HTMLElement.prototype.getBoundingClientRect;
        HTMLElement.prototype.getBoundingClientRect = function () {
            const label = this.getAttribute('aria-label');
            const height = this.hasAttribute('data-floating-panel-root') && label ? panelHeights.get(label) : undefined;
            if (height === undefined) return originalGetBoundingClientRect.call(this);
            return new happyWindow.DOMRect(0, 0, 0, height);
        };
    });

    afterEach(async () => {
        HTMLElement.prototype.getBoundingClientRect = originalGetBoundingClientRect;
        await act(async () => root.unmount());
        releaseSpacer?.();
        restoreGlobals();
        void happyWindow.happyDOM.close();
    });

    test('a panel that mounts holding the room keeps the room the panel before it held', async () => {
        publishFloatingPanelClearance(column, { clearance: 44, tailReserve: 296 });
        await act(async () => root.render(<ComposerFloatingPanel header="Questions" compact holdReserve />));
        expect(spacer.style.getPropertyValue('--chat-floating-panel-reserve')).toBe('296px');
    });

    test('a panel that does not hold the room takes its own height', async () => {
        publishFloatingPanelClearance(column, { clearance: 44, tailReserve: 296 });
        await act(async () => root.render(<ComposerFloatingPanel header="Questions" compact />));
        expect(spacer.style.getPropertyValue('--chat-floating-panel-reserve')).toBe(spacer.style.getPropertyValue('--chat-floating-panel-clearance'));
    });

    test('an exiting panel that resizes does not overwrite the replacement panel clearance', async () => {
        panelHeights.set('Expanded', 400);
        panelHeights.set('Collapsed', 32);
        await renderPanels(['Expanded']);
        expect(spacer.style.getPropertyValue('--chat-floating-panel-clearance')).toBe('400px');

        await renderPanels(['Expanded', 'Collapsed']);
        expect(spacer.style.getPropertyValue('--chat-floating-panel-clearance')).toBe('32px');

        const expanded = host.querySelector('[aria-label="Expanded"]');
        expect(expanded).not.toBeNull();
        panelHeights.set('Expanded', 520);
        await notifyResize(expanded!);
        expect(spacer.style.getPropertyValue('--chat-floating-panel-clearance')).toBe('32px');
        expect(spacer.style.getPropertyValue('--chat-floating-panel-reserve')).toBe('32px');

        await renderPanels(['Collapsed']);
        expect(spacer.style.getPropertyValue('--chat-floating-panel-clearance')).toBe('32px');
        expect(column.hasAttribute('data-floating-panel')).toBe(true);

        await act(async () => root.render(null));
        expect(spacer.style.getPropertyValue('--chat-floating-panel-clearance')).toBe('');
        expect(column.hasAttribute('data-floating-panel')).toBe(false);
    });

    test('removing the newest panel restores the clearance of the panel that remains', async () => {
        panelHeights.set('Old', 300);
        panelHeights.set('New', 32);
        await renderPanels(['Old']);
        expect(spacer.style.getPropertyValue('--chat-floating-panel-clearance')).toBe('300px');

        await renderPanels(['Old', 'New']);
        expect(spacer.style.getPropertyValue('--chat-floating-panel-clearance')).toBe('32px');

        await renderPanels(['Old']);
        expect(spacer.style.getPropertyValue('--chat-floating-panel-clearance')).toBe('300px');
    });
});

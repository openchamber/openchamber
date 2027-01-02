import { describe, expect, test } from 'bun:test';

import { findWaitingPage, isFollowReleaseKey, isMiddleButtonPan, isScrollToEndKey, nestedScrollableConsumesWheelUp } from './timelineScrollIntent';

const key = (
    k: string,
    modifiers: Partial<Pick<KeyboardEvent, 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey'>> = {},
) => ({ key: k, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, ...modifiers });

describe('isFollowReleaseKey', () => {
    test('upward navigation keys release follow', () => {
        for (const k of ['ArrowUp', 'PageUp', 'Home']) expect(isFollowReleaseKey(key(k))).toBe(true);
        expect(isFollowReleaseKey(key(' ', { shiftKey: true }))).toBe(true);
    });

    test('downward keys, plain space, and modified shortcuts do not', () => {
        for (const k of ['ArrowDown', 'PageDown', 'End', ' ', 'Pause', 'Enter']) {
            expect(isFollowReleaseKey(key(k))).toBe(false);
        }
        expect(isFollowReleaseKey(key('Home', { ctrlKey: true }))).toBe(false);
        expect(isFollowReleaseKey(key('ArrowUp', { metaKey: true }))).toBe(false);
        expect(isFollowReleaseKey(key('ArrowUp', { altKey: true }))).toBe(false);
    });
});

// The helpers only use Element#closest, scrollTop, and identity, so a minimal
// DOM stand-in built on EventTarget is enough — no renderer or jsdom.
class FakeElement extends EventTarget {
    scrollTop = 0;
    constructor(private readonly scrollable: boolean, private readonly parent: FakeElement | null = null) {
        super();
    }
    closest(selector: string): FakeElement | null {
        if (selector !== '[data-scrollable]') throw new Error(`unexpected selector ${selector}`);
        if (this.scrollable) return this;
        return this.parent?.closest(selector) ?? null;
    }
}
// SAFETY: the helpers narrow with `instanceof Element` / `instanceof HTMLElement`;
// registering the fakes under those globals keeps the narrowing honest in bun.
const installDomGlobals = () => {
    const previous = { Element: globalThis.Element, HTMLElement: globalThis.HTMLElement };
    Object.assign(globalThis, { Element: FakeElement, HTMLElement: FakeElement });
    return () => Object.assign(globalThis, previous);
};
// With the globals above installed, FakeElement IS the HTMLElement the helpers
// narrow to; reading it back through the global bridges the static type without
// asserting anything the runtime does not hold.
const asRoot = (element: FakeElement): HTMLElement => {
    if (!(element instanceof globalThis.HTMLElement)) throw new Error('DOM globals not installed');
    return element;
};

describe('nested scroller handling', () => {
    test('an upward wheel over a nested scroller with room above stays there', () => {
        const restore = installDomGlobals();
        try {
            const root = new FakeElement(false);
            const box = new FakeElement(true, root);
            const inner = new FakeElement(false, box);
            box.scrollTop = 40;
            expect(nestedScrollableConsumesWheelUp(asRoot(root), inner)).toBe(true);
            box.scrollTop = 0;
            expect(nestedScrollableConsumesWheelUp(asRoot(root), inner)).toBe(false);
            expect(nestedScrollableConsumesWheelUp(asRoot(root), new FakeElement(false, root))).toBe(false);
        } finally {
            restore();
        }
    });

    test('a middle-button press pans the timeline unless it lands in a nested scroller', () => {
        const restore = installDomGlobals();
        try {
            const root = new FakeElement(false);
            const row = new FakeElement(false, root);
            const box = new FakeElement(true, root);
            expect(isMiddleButtonPan(asRoot(root), { button: 1, target: row })).toBe(true);
            expect(isMiddleButtonPan(asRoot(root), { button: 1, target: box })).toBe(false);
            expect(isMiddleButtonPan(asRoot(root), { button: 0, target: row })).toBe(false);
        } finally {
            restore();
        }
    });
});

describe('isScrollToEndKey', () => {
    test('End and Cmd+Down count where the browser would scroll the transcript itself', async () => {
        const { Window } = await import('happy-dom');
        const browser = new Window();
        const values = { document: browser.document, Element: browser.Element, KeyboardEvent: browser.KeyboardEvent, getComputedStyle: browser.getComputedStyle.bind(browser) };
        const previous = Object.keys(values).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
        for (const [name, value] of Object.entries(values)) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
        try {
            const root = document.createElement('div');
            root.innerHTML = '<p></p><button></button><input type="checkbox"><input><textarea></textarea><div contenteditable="true"><b></b></div><section style="overflow-y:auto"><i></i></section><aside style="overflow-y:hidden"></aside>';
            document.body.append(root);
            const at = (selector: string) => {
                const element = root.querySelector(selector);
                if (!element) throw new Error(`no ${selector}`);
                return element;
            };
            for (const [selector, scrollTop] of [['section', 0], ['aside', 0]] as const) {
                for (const [name, value] of Object.entries({ scrollHeight: 300, clientHeight: 100, scrollTop })) {
                    Object.defineProperty(at(selector), name, { value, configurable: true, writable: true });
                }
            }
            const counts = (target: Element, init: KeyboardEventInit) => {
                let counted = false;
                root.addEventListener('keydown', (event) => { counted = isScrollToEndKey(root, event); }, { once: true });
                target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ...init }));
                return counted;
            };
            const end = { key: 'End' };
            for (const selector of ['p', 'button', 'input[type=checkbox]', 'aside']) expect(counts(at(selector), end)).toBe(true);
            for (const selector of ['input:not([type])', 'textarea', 'b', 'i']) expect(counts(at(selector), end)).toBe(false);
            at('section').scrollTop = 200;
            expect(counts(at('i'), end)).toBe(true);

            expect(counts(at('p'), { key: 'ArrowDown', metaKey: true })).toBe(true);
            expect(counts(at('p'), { key: 'End', ctrlKey: true })).toBe(true);
            for (const init of [{ key: 'ArrowDown' }, { key: 'PageDown' }, { key: ' ' }, { key: 'End', shiftKey: true }, { key: 'End', altKey: true }, { key: 'End', metaKey: true }]) {
                expect(counts(at('p'), init)).toBe(false);
            }
        } finally {
            for (const [name, descriptor] of previous) {
                if (descriptor) Object.defineProperty(globalThis, name, descriptor);
                else Reflect.deleteProperty(globalThis, name);
            }
            browser.close();
        }
    });
});

describe('findWaitingPage', () => {
    test('a named block wins over an earlier waiting block; no name takes the first', async () => {
        const { Window } = await import('happy-dom');
        const browser = new Window();
        const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
        Object.defineProperty(globalThis, 'document', { value: browser.document, configurable: true, writable: true });
        try {
            const scroller = document.createElement('div');
            scroller.innerHTML = '<div data-waiting-page="page-1"></div><p></p><div data-waiting-page="form-1"></div>';
            const blocks = scroller.querySelectorAll<HTMLElement>('[data-waiting-page]');
            expect(findWaitingPage(scroller, 'form-1')).toBe(blocks[1]);
            expect(findWaitingPage(scroller, null)).toBe(blocks[0]);
            expect(findWaitingPage(scroller, 'form-2')).toBeNull();
        } finally {
            if (previous) Object.defineProperty(globalThis, 'document', previous);
            else Reflect.deleteProperty(globalThis, 'document');
            browser.close();
        }
    });
});

import React, { act } from 'react';
import { describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

import type { ComposerLanguageContext } from '../../language/tokenize';
import {
    getComposerBoundHeight,
    getComposerBoundTop,
    getComposerCaretRoom,
    getComposerHeightLimit,
    getComposerHostHeightLimit,
    getPinnedComposerHeightLimit,
    getPinnedComposerVisibleHeight,
    isComposerContentCapped,
    observeComposerBoundStrips,
} from '../heightLimit';

describe('getComposerHeightLimit', () => {
    test('keeps short composer content below both limits', () => {
        const contentHeight = 120;
        const limit = getComposerHeightLimit({
            maxLinesHeight: 360,
            boundHeight: 640,
            surroundingHeight: 180,
            boundGapPx: 4,
        });

        expect(Math.min(contentHeight, limit)).toBe(contentHeight);
    });

    test('[issue-2533] keeps long failed-dictation salvage text and its controls inside the mobile bound', () => {
        const salvageTextHeight = 1800;
        const boundHeight = 640;
        const surroundingHeight = 316;
        const boundGapPx = 4;
        const limit = getComposerHeightLimit({
            maxLinesHeight: 360,
            boundHeight,
            surroundingHeight,
            boundGapPx,
        });
        const appliedHeight = Math.min(salvageTextHeight, limit);

        expect(appliedHeight).toBe(320);
        expect(appliedHeight + surroundingHeight + boundGapPx).toBeLessThanOrEqual(boundHeight);
    });

    test('[issue-2533] keeps failed-dictation salvage text bounded after a short viewport reflow', () => {
        expect(getComposerHostHeightLimit({
            maxLinesHeight: 360,
            editorHeight: 52,
            renderedScrollHeight: 15,
            boundHeight: 361,
            branchHeight: 357,
            hostHeight: 52,
            boundGapPx: 4,
        })).toBe(52);
    });

    test('[issue-2533] does not feed the applied salvage height back into its limit', () => {
        const dimensions = {
            maxLinesHeight: 360,
            editorHeight: 52,
            renderedScrollHeight: 52,
            boundHeight: 640,
            boundGapPx: 4,
        };

        const initial = getComposerHostHeightLimit({
            ...dimensions,
            branchHeight: 316,
            hostHeight: 52,
        });
        const afterGrowth = getComposerHostHeightLimit({
            ...dimensions,
            branchHeight: 624,
            hostHeight: 360,
        });

        expect(initial).toBe(360);
        expect(afterGrowth).toBe(initial);
    });

    test('uses the line cap when a tablet has more vertical room', () => {
        expect(getComposerHeightLimit({
            maxLinesHeight: 360,
            boundHeight: 1200,
            surroundingHeight: 220,
            boundGapPx: 4,
        })).toBe(360);
    });

    test('keeps the line cap when no positive screen budget can be measured', () => {
        expect(getComposerHeightLimit({
            maxLinesHeight: 360,
            boundHeight: 320,
            surroundingHeight: 340,
            boundGapPx: 4,
        })).toBe(360);
    });

    test('falls back to the line cap when no screen bound is available', () => {
        expect(getComposerHeightLimit({ maxLinesHeight: 180 })).toBe(180);
    });
});

describe('getPinnedComposerHeightLimit', () => {
    test('keeps room for the whole caret and its reveal margin when the rows around the editor take all the room', () => {
        expect(getPinnedComposerHeightLimit(360, 200, 24)).toBe(200);
        expect(getPinnedComposerHeightLimit(360, 11, 24)).toBe(33);
        expect(getPinnedComposerHeightLimit(360, -45, 24)).toBe(33);
        expect(getPinnedComposerHeightLimit(360, 500, 24)).toBe(360);
    });
});

describe('getPinnedComposerVisibleHeight', () => {
    test('uses the visual viewport when the keyboard shrinks only it', () => {
        expect(getPinnedComposerVisibleHeight({
            viewportTop: 0, viewportHeight: 355, layoutHeight: 844, boundTop: 0,
        })).toBe(355);
    });

    test('starts at the bound top when the column begins below the viewport top', () => {
        expect(getPinnedComposerVisibleHeight({
            viewportTop: 40, viewportHeight: 700, layoutHeight: 844, boundTop: 120,
        })).toBe(620);
    });

    test('compares a panned viewport with the bound in layout coordinates', () => {
        expect(getPinnedComposerVisibleHeight({
            viewportTop: 489, viewportHeight: 355, layoutHeight: 844, boundTop: 56,
        })).toBe(355);
        expect(getPinnedComposerVisibleHeight({
            viewportTop: 40, viewportHeight: 355, layoutHeight: 844, boundTop: 56,
        })).toBe(339);
    });

    test('never exceeds the layout height and never goes negative', () => {
        expect(getPinnedComposerVisibleHeight({
            viewportTop: 0, viewportHeight: 1200, layoutHeight: 844,
        })).toBe(844);
        expect(getPinnedComposerVisibleHeight({
            viewportTop: 700, viewportHeight: 100, layoutHeight: 844, boundTop: 900,
        })).toBe(0);
    });
});

describe('isComposerContentCapped', () => {
    test('[issue-4004] treats a sub-line overflow of fitting text as fitting', () => {
        expect(isComposerContentCapped(21, 21, 21)).toBe(false);
        expect(isComposerContentCapped(22.4, 21, 21)).toBe(false);
        expect(isComposerContentCapped(84, 168, 21)).toBe(false);
    });

    test('scrolls once the text is a line or more past the cap', () => {
        expect(isComposerContentCapped(189, 168, 21)).toBe(true);
    });
});

function withDom<T>(fn: (dom: Window, triggerResize: (target: Element) => void) => Promise<T> | T): Promise<T> {
    const dom = new Window({ url: 'http://localhost/' });
    const observed: Array<{ target: Element; callback: () => void }> = [];
    const triggerResize = (target: Element) => {
        for (const entry of observed) {
            if (entry.target === target) entry.callback();
        }
    };
    const names = ['window', 'document', 'navigator', 'HTMLElement', 'Element', 'Node', 'ResizeObserver', 'MutationObserver', 'requestAnimationFrame', 'cancelAnimationFrame', 'getComputedStyle', 'IS_REACT_ACT_ENVIRONMENT'] as const;
    const saved = names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
    class StubResizeObserver {
        private readonly callback: () => void;
        constructor(callback: () => void) { this.callback = callback; }
        observe(target: Element) { observed.push({ target, callback: this.callback }); }
        unobserve(target: Element) {
            for (let i = observed.length - 1; i >= 0; i -= 1) {
                if (observed[i].target === target && observed[i].callback === this.callback) observed.splice(i, 1);
            }
        }
        disconnect() {
            for (let i = observed.length - 1; i >= 0; i -= 1) {
                if (observed[i].callback === this.callback) observed.splice(i, 1);
            }
        }
    }
    Object.defineProperty(dom, 'ResizeObserver', { value: StubResizeObserver, configurable: true, writable: true });
    Object.assign(globalThis, {
        window: dom,
        document: dom.document,
        navigator: dom.navigator,
        HTMLElement: dom.HTMLElement,
        Element: dom.Element,
        Node: dom.Node,
        ResizeObserver: StubResizeObserver,
        MutationObserver: dom.MutationObserver,
        requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
        cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
        getComputedStyle: dom.getComputedStyle.bind(dom),
        IS_REACT_ACT_ENVIRONMENT: true,
    });
    return Promise.resolve()
        .then(() => fn(dom, triggerResize))
        .finally(() => {
            for (const [name, desc] of saved) {
                if (desc) Object.defineProperty(globalThis, name, desc);
                else Reflect.deleteProperty(globalThis, name);
            }
            void dom.happyDOM.close();
        });
}

describe('chat strip bounds inside [data-composer-bound]', () => {
    test('[issue-9536] advances boundTop past visible lead and pinned strips', () => withDom((dom) => {
        expect(getComposerBoundTop(null)).toBeUndefined();

        const bound = document.createElement('div');
        bound.getBoundingClientRect = () => new dom.DOMRect(0, 56, 390, 788);
        expect(getComposerBoundTop(bound)).toBe(56);

        const lead = document.createElement('div');
        lead.setAttribute('data-chat-strip', '');
        lead.getBoundingClientRect = () => new dom.DOMRect(0, 56, 390, 36);
        const hiddenStrip = document.createElement('div');
        hiddenStrip.setAttribute('data-chat-strip', '');
        hiddenStrip.getBoundingClientRect = () => new dom.DOMRect(0, 0, 0, 0);
        const pinned = document.createElement('div');
        pinned.setAttribute('data-chat-strip', '');
        pinned.getBoundingClientRect = () => new dom.DOMRect(0, 92, 390, 36);
        const transcript = document.createElement('div');
        transcript.getBoundingClientRect = () => new dom.DOMRect(0, 128, 390, 716);
        bound.append(lead, hiddenStrip, pinned, transcript);

        expect(getComposerBoundTop(bound)).toBe(128);
    }));

    test('[issue-9536] subtracts visible chat strips from boundHeight, clamps at zero, and treats 0px bound as unmeasured', () => withDom(() => {
        expect(getComposerBoundHeight(null)).toBeUndefined();

        const bound = document.createElement('div');
        let boundClientHeight = 0;
        Object.defineProperty(bound, 'clientHeight', { get: () => boundClientHeight });
        expect(getComposerBoundHeight(bound)).toBeUndefined();

        boundClientHeight = 364;
        expect(getComposerBoundHeight(bound)).toBe(364);

        const lead = document.createElement('div');
        lead.setAttribute('data-chat-strip', '');
        Object.defineProperty(lead, 'offsetHeight', { value: 36 });
        const pinned = document.createElement('div');
        pinned.setAttribute('data-chat-strip', '');
        Object.defineProperty(pinned, 'offsetHeight', { value: 36 });
        const nonStrip = document.createElement('div');
        Object.defineProperty(nonStrip, 'offsetHeight', { value: 200 });
        bound.append(lead, pinned, nonStrip);

        expect(getComposerBoundHeight(bound)).toBe(292);

        boundClientHeight = 40;
        expect(getComposerBoundHeight(bound)).toBe(0);
    }));

    test('[issue-9536] floors tight non-Android viewports at caret room instead of jumping to maxLines when strips exhaust the column', () => {
        const caretRoom = getComposerCaretRoom(21);
        expect(caretRoom).toBe(30);

        // Landscape 146px column with one 36px strip (boundHeight 110) and 114px chrome: available is -8, clamped to caretRoom instead of 336.
        expect(getComposerHeightLimit({
            maxLinesHeight: 21 * 16,
            boundHeight: 110,
            surroundingHeight: 114,
            boundGapPx: 4,
            minHeight: caretRoom,
        })).toBe(caretRoom);

        // Compact portrait 296px column with two 36px strips (boundHeight 224) and 242px surrounding rows: stays at caretRoom instead of jumping to 362.
        expect(getComposerHostHeightLimit({
            maxLinesHeight: 21 * 16,
            editorHeight: 80,
            renderedScrollHeight: 54,
            boundHeight: 224,
            branchHeight: 322,
            hostHeight: 80,
            boundGapPx: 4,
            minHeight: caretRoom,
        })).toBe(caretRoom);
    });

    test('[issue-9536] observes late strip mount, resize, and removal while ignoring non-strip siblings', () => withDom(async (_dom, triggerResize) => {
        const bound = document.createElement('div');
        document.body.append(bound);
        let changes = 0;
        const stop = observeComposerBoundStrips(bound, () => { changes += 1; });

        const nonStrip = document.createElement('div');
        bound.append(nonStrip);
        await Promise.resolve();
        expect(changes).toBe(0);

        const strip = document.createElement('div');
        strip.setAttribute('data-chat-strip', '');
        bound.append(strip);
        await Promise.resolve();
        expect(changes).toBe(1);

        triggerResize(strip);
        expect(changes).toBe(2);

        strip.remove();
        await Promise.resolve();
        expect(changes).toBe(3);

        triggerResize(strip);
        expect(changes).toBe(3);

        stop();
        const afterStop = document.createElement('div');
        afterStop.setAttribute('data-chat-strip', '');
        bound.append(afterStop);
        await Promise.resolve();
        expect(changes).toBe(3);
    }));

    test('[issue-9536] useComposerHeightLimit subtracts chat strips and reacts when one mounts or leaves', () => withDom(async () => {
        const { createRoot } = await import('react-dom/client');
        const { useComposerHeightLimit } = await import('../useComposerHeightLimit');

        const bound = document.createElement('div');
        bound.setAttribute('data-composer-bound', '');
        Object.defineProperty(bound, 'clientHeight', { value: 364, configurable: true });
        const branch = document.createElement('div');
        Object.defineProperty(branch, 'offsetHeight', { value: 220 });
        const host = document.createElement('div');
        Object.defineProperty(host, 'offsetHeight', { value: 80 });
        const editor = document.createElement('div');
        editor.setAttribute('data-chat-input', 'true');
        Object.defineProperty(editor, 'offsetHeight', { value: 80 });
        const scroller = document.createElement('div');
        scroller.className = 'cm-scroller';
        Object.defineProperty(scroller, 'offsetHeight', { value: 54 });
        const content = document.createElement('div');
        content.className = 'cm-content';
        content.style.lineHeight = '21px';
        editor.append(scroller, content);
        host.append(editor);
        branch.append(host);
        bound.append(branch);
        document.body.append(bound);

        let latest: number | null = null;
        const Probe = () => {
            latest = useComposerHeightLimit({
                active: true,
                hostRef: { current: host },
                maxLines: 16,
                boundSelector: '[data-composer-bound]',
                boundGapPx: 4,
            });
            return null;
        };

        const mountPoint = document.createElement('div');
        document.body.append(mountPoint);
        const root = createRoot(mountPoint);
        await act(async () => root.render(React.createElement(Probe)));
        // No strip: bound 364 - surrounding (220 - 80 = 140) - gap 4 = 220.
        expect(latest).toBe(220);

        const strip = document.createElement('div');
        strip.setAttribute('data-chat-strip', '');
        Object.defineProperty(strip, 'offsetHeight', { value: 36 });
        await act(async () => {
            bound.prepend(strip);
            await Promise.resolve();
        });
        // With 36px strip: bound 328 - 140 - 4 = 184.
        expect(latest).toBe(184);

        await act(async () => {
            strip.remove();
            await Promise.resolve();
        });
        expect(latest).toBe(220);

        await act(async () => root.unmount());
    }));

    test('[issue-9536] ComposerEditor caps scrollDOM below chat strips and updates when a strip mounts or unmounts', () => withDom(async () => {
        const { createRoot } = await import('react-dom/client');
        const { ComposerEditor } = await import('../ComposerEditor');

        const bound = document.createElement('div');
        bound.setAttribute('data-composer-bound', '');
        Object.defineProperty(bound, 'clientHeight', { value: 364, configurable: true });
        const branch = document.createElement('div');
        Object.defineProperty(branch, 'offsetHeight', { value: 220 });
        bound.append(branch);
        document.body.append(bound);

        const editorRef = React.createRef<import('../ComposerEditor').ComposerEditorHandle>();
        const languageContext: ComposerLanguageContext = {
            inputMode: 'normal',
            knownAgentNames: new Set(),
            confirmedMentions: new Set(),
            knownSlashNames: new Set(),
            knownSnippetTriggers: new Set(),
            attachmentFilenames: [],
        };

        const root = createRoot(branch);
        await act(async () => root.render(React.createElement(ComposerEditor, {
            ref: editorRef,
            value: 'hello',
            languageContext,
            onChange: () => {},
            maxLines: 16,
            boundSelector: '[data-composer-bound]',
            boundGapPx: 4,
        })));

        const scroller = editorRef.current?.getScrollDOM();
        const content = branch.querySelector<HTMLElement>('.cm-content');
        if (!scroller || !content) throw new Error('editor did not mount');
        Object.defineProperty(scroller, 'offsetHeight', { value: 54 });
        content.style.lineHeight = '21px';

        // Trigger measurement by adding a 36px strip: bound 328 - surrounding (220 - 54 = 166) - gap 4 = 158px.
        const strip = document.createElement('div');
        strip.setAttribute('data-chat-strip', '');
        Object.defineProperty(strip, 'offsetHeight', { value: 36 });
        await act(async () => {
            bound.prepend(strip);
            await Promise.resolve();
        });
        expect(scroller.style.maxHeight).toBe('158px');

        // Removing the strip restores the 36px budget: 364 - 166 - 4 = 194px.
        await act(async () => {
            strip.remove();
            await Promise.resolve();
        });
        expect(scroller.style.maxHeight).toBe('194px');

        // Tight landscape viewport where strips and chrome exceed the column: stays at caretRoom (30px) instead of snapping to 16 lines (336px).
        Object.defineProperty(bound, 'clientHeight', { value: 146, configurable: true });
        await act(async () => {
            bound.prepend(strip);
            await Promise.resolve();
        });
        expect(scroller.style.maxHeight).toBe('30px');

        await act(async () => root.unmount());
    }));
});

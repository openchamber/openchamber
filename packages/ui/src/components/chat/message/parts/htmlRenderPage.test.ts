import { beforeEach, describe, expect, test } from 'bun:test';
import { Window, type Element as HappyElement, type Event as HappyEvent, type Node as HappyNode, type Range as HappyRange } from 'happy-dom';

import { locateChatQuote } from '@/lib/chatQuoteAnchor';

import {
    buildHtmlRenderDocument,
    htmlRenderAnswerStateMessage,
    htmlRenderClearSelectionMessage,
    htmlRenderMarksMessage,
    htmlRenderPointerMessage,
    htmlRenderReportSizeMessage,
    htmlRenderRevealMessage,
    htmlRenderSubmitReply,
    readHtmlRenderFrameMessage,
    type HtmlRenderAnswerState,
    type HtmlRenderTheme,
} from './htmlRender';

/**
 * Runs the bootstrap a page really gets, in a DOM whose parent is a stub, to
 * check what no string match can: that the page measures anchors the way the
 * chat does, finds them again, and answers the host's messages.
 */

const theme: HtmlRenderTheme = { appearance: 'light', variables: { '--background': '#fff' } };

type FrameReport = ReturnType<typeof readHtmlRenderFrameMessage>;

const BODY = '<p>Use <strong>bold</strong> text here.</p><p>fix it now</p><p>then fix it later</p>';

const styleValue = (element: HappyElement | null | undefined, property: string): string | null => {
    const style = element?.getAttribute('style');
    if (!style) return null;
    const match = new RegExp(`(?:^|;)\\s*${property}:\\s*([^;]+)`).exec(style);
    return match?.[1]?.trim() ?? null;
};

const settle = () => new Promise((resolve) => setTimeout(resolve, 260));

// Timers the page script schedules run only when the test moves the clock.
type ManualClock = ReturnType<typeof manualClock>;
const manualClock = () => {
    let now = 0;
    const due: { at: number; run: () => void }[] = [];
    return {
        setTimeout: (run: () => void, delay = 0) => due.push({ at: now + delay, run }),
        advance: (ms: number) => {
            now += ms;
            for (let next = due.findIndex((timer) => timer.at <= now); next !== -1; next = due.findIndex((timer) => timer.at <= now)) {
                due.splice(next, 1)[0].run();
            }
        },
    };
};

const mountPage = (answerState?: HtmlRenderAnswerState, body = BODY, clock?: ManualClock) => {
    const win = new Window({ url: 'http://localhost' });
    // What the page posted, as the host reads it, and as JSON.
    const reports: FrameReport[] = [];
    const sent: string[] = [];
    const parent = new Window({ url: 'http://localhost' });
    parent.postMessage = (data: MessageEvent['data']) => {
        sent.push(JSON.stringify(data));
        reports.push(readHtmlRenderFrameMessage({ data }));
    };
    Object.defineProperty(win, 'parent', { value: parent, configurable: true });
    // happy-dom has no CSS Custom Highlight API; a recording stand-in.
    const highlights = new Map<string, HappyRange[]>();
    class FakeHighlight extends Set<HappyRange> {
        // The real one takes its ranges as arguments.
        constructor(...ranges: HappyRange[]) { super(ranges); }
    }
    const customHighlights = {
        set: (name: string, highlight: Set<HappyRange>) => { highlights.set(name, [...highlight]); },
        delete: (name: string) => { highlights.delete(name); },
    };
    const css = { highlights: customHighlights };
    Object.defineProperty(win, 'Highlight', { value: FakeHighlight, configurable: true });
    Object.defineProperty(win, 'CSS', { value: css, configurable: true });
    const source = buildHtmlRenderDocument(`<!doctype html><html><head></head><body>${BODY}</body></html>`, theme, { answerState });
    // The bootstrap and the answer script, in the order the page runs them.
    const script = [...source.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => match[1]).join(';');
    if (!script) throw new Error('no bootstrap');
    const answerJson = /<script type="application\/json" id="oc-html-render-answer">[\s\S]*?<\/script>/.exec(source)?.[0] ?? '';
    win.document.body.innerHTML = body;
    win.document.head.innerHTML = `<style id="oc-html-render-theme"></style>${answerJson}`;
    // happy-dom does not run a script the test appends, so the scripts run
    // with the page's globals passed in by name.
    const globals = {
        window: win,
        document: win.document,
        navigator: win.navigator,
        CSS: css,
        Highlight: FakeHighlight,
        MutationObserver: win.MutationObserver,
        ResizeObserver: win.ResizeObserver,
        getComputedStyle: win.getComputedStyle.bind(win),
        requestAnimationFrame: win.requestAnimationFrame.bind(win),
        setTimeout: clock ? clock.setTimeout : win.setTimeout.bind(win),
        clearTimeout: win.clearTimeout.bind(win),
        URL: win.URL,
    };
    const run = (code: string) => new Function(...Object.keys(globals), code)(...Object.values(globals));
    run(script);
    const send = (data: MessageEvent['data']) => {
        win.dispatchEvent(new win.MessageEvent('message', { data, source: parent }));
    };
    const select = (text: string, occurrence = 0) => {
        const body = win.document.body;
        const stream = body.textContent ?? '';
        let start = -1;
        for (let seen = 0; seen <= occurrence; seen += 1) start = stream.indexOf(text, start + 1);
        const walker = win.document.createTreeWalker(body, 4);
        const range = win.document.createRange();
        let offset = 0;
        let node: HappyNode | null;
        let started = false;
        while ((node = walker.nextNode())) {
            const length = node.textContent?.length ?? 0;
            if (!started && start < offset + length) { range.setStart(node, start - offset); started = true; }
            if (started && start + text.length <= offset + length) { range.setEnd(node, start + text.length - offset); break; }
            offset += length;
        }
        const selection = win.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        win.document.dispatchEvent(new win.Event('selectionchange'));
        return { stream, start };
    };
    return { win, reports, sent, highlights, send, select, run };
};

describe('the page bootstrap', () => {
    let page: ReturnType<typeof mountPage>;
    beforeEach(() => {
        page = mountPage();
    });

    test('reports a selection with the anchor the chat would measure', async () => {
        const text = 'bold text here.fix';
        const { stream, start } = page.select(text);
        await settle();

        const report = page.reports.filter((message) => message?.kind === 'selection').at(-1);
        // The chat's own capture (lib/chatQuoteAnchor.ts): 32 characters of
        // context either side and the start offset, in the same text stream.
        expect(report).toEqual({
            kind: 'selection',
            text,
            rect: { top: 0, left: 0, width: 0, height: 0 },
            anchor: { text, prefix: stream.slice(Math.max(0, start - 32), start), suffix: stream.slice(start + text.length, start + text.length + 32), start },
        });
        expect(report?.kind === 'selection' && report.anchor ? locateChatQuote(stream, report.anchor) : null).toBe(start);
    });

    test('paints the marks the host posts, finding repeated text by its surroundings', () => {
        const stream = page.win.document.body.textContent ?? '';
        const start = stream.indexOf('then fix it') + 'then '.length;
        const marks = [
            { id: 'a', anchor: { text: 'fix it', prefix: stream.slice(Math.max(0, start - 32), start), suffix: stream.slice(start + 6, start + 38), start }, focused: false, number: 1, readOnly: false },
            { id: 'b', anchor: { text: 'not on the page', prefix: '', suffix: '', start: 0 }, focused: true, readOnly: true },
        ];

        page.send(htmlRenderMarksMessage(marks));

        const painted = page.highlights.get('oc-chat-quote') ?? [];
        expect(painted).toHaveLength(1);
        expect(painted[0]?.toString()).toBe('fix it');
        // It is the second occurrence, the one in "then fix it later".
        const before = page.win.document.createRange();
        before.setStart(page.win.document.body, 0);
        if (painted[0]) before.setEnd(painted[0].startContainer, painted[0].startOffset);
        expect(before.toString().length).toBe(start);
        // The unresolvable mark paints nothing, and nothing is drawn stronger.
        expect(page.highlights.get('oc-chat-quote-focus')).toBeUndefined();

        page.send(htmlRenderMarksMessage([]));
        expect(page.highlights.get('oc-chat-quote')).toBeUndefined();
        expect(page.win.document.querySelector('[data-oc-quote-capsules]')).toBeNull();
    });

    test('renders numbered draft capsules while history marks stay underline-only and invalid marks filter out', () => {
        const page = mountPage(undefined, '<p>Use bold text here.</p><p>fix it now</p>');
        const win = page.win;
        Object.defineProperty(win.document.documentElement, 'clientWidth', { configurable: true, value: 400 });
        const rects = new Map([
            ['bold text', { left: 50, top: 40, width: 70, height: 20 }],
            ['fix it now', { left: 30, top: 100, width: 90, height: 20 }],
        ]);
        Object.defineProperty(win.Range.prototype, 'getClientRects', {
            configurable: true,
            value: function(this: HappyRange) {
                const rect = rects.get(this.toString());
                return rect ? [new win.DOMRect(rect.left, rect.top, rect.width, rect.height)] : [];
            },
        });
        Object.defineProperty(win.Range.prototype, 'getBoundingClientRect', {
            configurable: true,
            value: function(this: HappyRange) {
                const rect = rects.get(this.toString());
                return rect ? new win.DOMRect(rect.left, rect.top, rect.width, rect.height) : new win.DOMRect(0, 0, 0, 0);
            },
        });
        const stream = win.document.body.textContent ?? '';
        const anchorFor = (text: string) => {
            const start = stream.indexOf(text);
            return { text, prefix: stream.slice(Math.max(0, start - 32), start), suffix: stream.slice(start + text.length, start + text.length + 32), start };
        };
        const draft = { id: 'draft-a', anchor: anchorFor('bold text'), focused: false, number: 1, readOnly: false };
        const sent = { id: 'sent-b', anchor: anchorFor('fix it now'), focused: false, readOnly: true };
        const unresolved = { id: 'missing', anchor: { text: 'not here', prefix: '', suffix: '', start: 0 }, focused: false, readOnly: true };
        const fractional = { id: 'fractional', anchor: anchorFor('bold text'), focused: false, number: 1.5, readOnly: true };
        const draftWithoutNumber = { id: 'draft-no-number', anchor: anchorFor('bold text'), focused: false, readOnly: false };

        expect(htmlRenderMarksMessage([draft]).marks[0]).toEqual({
            id: 'draft-a', anchor: draft.anchor, focused: false, number: 1, readOnly: false,
        });
        expect(htmlRenderMarksMessage([sent]).marks[0]).toEqual({
            id: 'sent-b', anchor: sent.anchor, focused: false, readOnly: true,
        });
        expect('number' in htmlRenderMarksMessage([sent]).marks[0]!).toBe(false);

        page.send(htmlRenderMarksMessage([draft, sent, unresolved, fractional, draftWithoutNumber]));
        page.send({
            type: 'openchamber:html-render:marks',
            marks: [
                draft,
                sent,
                { id: 'bad-readonly', anchor: anchorFor('bold text'), focused: false, number: 4, readOnly: 'yes' },
            ],
        });

        const overlay = win.document.querySelector('[data-oc-quote-capsules]');
        expect(overlay?.className).toBe('oc-chat-quote-capsules');
        const capsules = overlay?.querySelectorAll('.oc-chat-quote-capsule') ?? [];
        expect(capsules).toHaveLength(1);
        const draftCapsule = overlay?.querySelector('[data-oc-quote-capsule="draft-a"]');
        expect(overlay?.querySelector('[data-oc-quote-capsule="sent-b"]')).toBeNull();
        expect(styleValue(draftCapsule, 'left')).toBe('50px');
        expect(styleValue(draftCapsule, 'top')).toBe('18px');
        expect(styleValue(draftCapsule, 'width')).toBe('18px');
        expect(draftCapsule?.textContent).toBe('1');
        expect(draftCapsule?.querySelector('svg')).toBeNull();
        expect(overlay?.querySelector('[data-oc-quote-capsule="missing"]')).toBeNull();
        expect(overlay?.querySelector('[data-oc-quote-capsule="fractional"]')).toBeNull();
        expect(overlay?.querySelector('[data-oc-quote-capsule="draft-no-number"]')).toBeNull();
        expect(overlay?.querySelector('[data-oc-quote-capsule="bad-readonly"]')).toBeNull();
        expect(page.highlights.get('oc-chat-quote')).toHaveLength(2);

        const beforeCapsuleClick = page.reports.length;
        draftCapsule?.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
        expect(page.reports.slice(beforeCapsuleClick).filter((report) => report?.kind === 'mark-click')).toEqual([
            { kind: 'mark-click', id: 'draft-a', rect: { top: 40, left: 50, width: 70, height: 20 } },
        ]);

        const beforeHighlightClick = page.reports.length;
        win.document.querySelector('p')?.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true, clientX: 60, clientY: 50 }));
        expect(page.reports.slice(beforeHighlightClick).filter((report) => report?.kind === 'mark-click')).toEqual([
            { kind: 'mark-click', id: 'draft-a', rect: { top: 40, left: 50, width: 70, height: 20 } },
        ]);

        const beforeHistoryClick = page.reports.length;
        win.document.querySelector('p')?.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true, clientX: 60, clientY: 110 }));
        expect(page.reports.slice(beforeHistoryClick).filter((report) => report?.kind === 'mark-click')).toEqual([
            { kind: 'mark-click', id: 'sent-b', rect: { top: 100, left: 30, width: 90, height: 20 } },
        ]);

        page.send(htmlRenderMarksMessage([sent]));
        expect(win.document.querySelector('[data-oc-quote-capsules]')).toBeNull();
        expect(win.document.querySelectorAll('.oc-chat-quote-capsule')).toHaveLength(0);
        expect(page.highlights.get('oc-chat-quote')).toHaveLength(1);

        page.send(htmlRenderMarksMessage([]));
        expect(win.document.querySelector('[data-oc-quote-capsules]')).toBeNull();
        expect(win.document.querySelectorAll('.oc-chat-quote-capsule')).toHaveLength(0);
        expect(page.highlights.get('oc-chat-quote')).toBeUndefined();
    });

    test('offsets page capsules that share a start point and clamps them to the page width', () => {
        const page = mountPage(undefined, '<p>fix it now</p>');
        const win = page.win;
        Object.defineProperty(win, 'innerWidth', { configurable: true, value: 200 });
        Object.defineProperty(win.document.documentElement, 'clientWidth', { configurable: true, value: 200 });
        Object.defineProperty(win.Range.prototype, 'getClientRects', {
            configurable: true,
            value: function(this: HappyRange) {
                return this.toString() === 'fix it now'
                    ? [new win.DOMRect(190, 50, 10, 20)]
                    : [];
            },
        });
        Object.defineProperty(win.Range.prototype, 'getBoundingClientRect', {
            configurable: true,
            value: function(this: HappyRange) {
                return this.toString() === 'fix it now'
                    ? new win.DOMRect(190, 50, 10, 20)
                    : new win.DOMRect(0, 0, 0, 0);
            },
        });
        const stream = win.document.body.textContent ?? '';
        const start = stream.indexOf('fix it now');
        const anchor = { text: 'fix it now', prefix: stream.slice(Math.max(0, start - 32), start), suffix: stream.slice(start + 10, start + 42), start };
        page.send(htmlRenderMarksMessage([
            { id: 'one', anchor, focused: false, number: 1, readOnly: false },
            { id: 'two', anchor, focused: false, number: 2, readOnly: false },
        ]));
        const first = win.document.querySelector('[data-oc-quote-capsule="one"]');
        const second = win.document.querySelector('[data-oc-quote-capsule="two"]');
        expect(styleValue(first, 'left')).toBe('160px');
        expect(styleValue(second, 'left')).toBe('182px');
        expect(styleValue(first, 'width')).toBe('18px');
        expect(styleValue(second, 'width')).toBe('18px');
    });

    test('places page capsules off text line boxes on later lines and offsets duplicates safely', () => {
        const page = mountPage(undefined, '<p>first line fills width</p><p>before fix it now after</p>');
        const win = page.win;
        Object.defineProperty(win, 'innerWidth', { configurable: true, value: 500 });
        Object.defineProperty(win.document.documentElement, 'clientWidth', { configurable: true, value: 500 });
        const firstLine = { left: 26, top: 40, width: 268, height: 20 };
        const secondLine = { left: 26, top: 80, width: 268, height: 20 };
        const selection = { left: 40, top: 80, width: 56, height: 20 };
        const rectFor = (text: string) => {
            if (text === 'first line fills width') return firstLine;
            if (text === 'before fix it now after' || text === 'fix it now') return text === 'fix it now' ? selection : secondLine;
            return null;
        };
        Object.defineProperty(win.Range.prototype, 'getClientRects', {
            configurable: true,
            value: function(this: HappyRange) {
                const rect = rectFor(this.toString());
                return rect ? [new win.DOMRect(rect.left, rect.top, rect.width, rect.height)] : [];
            },
        });
        Object.defineProperty(win.Range.prototype, 'getBoundingClientRect', {
            configurable: true,
            value: function(this: HappyRange) {
                const rect = rectFor(this.toString());
                return rect ? new win.DOMRect(rect.left, rect.top, rect.width, rect.height) : new win.DOMRect(0, 0, 0, 0);
            },
        });
        const stream = win.document.body.textContent ?? '';
        const start = stream.indexOf('fix it now');
        const anchor = { text: 'fix it now', prefix: stream.slice(Math.max(0, start - 32), start), suffix: stream.slice(start + 10, start + 42), start };
        page.send(htmlRenderMarksMessage([
            { id: 'first', anchor, focused: false, number: 1, readOnly: false },
            { id: 'second', anchor, focused: false, number: 2, readOnly: false },
        ]));
        const first = win.document.querySelector('[data-oc-quote-capsule="first"]');
        const second = win.document.querySelector('[data-oc-quote-capsule="second"]');
        expect(styleValue(first, 'left')).toBe('40px');
        expect(styleValue(first, 'top')).toBe('104px');
        expect(styleValue(second, 'left')).toBe('62px');
        expect(styleValue(second, 'top')).toBe('104px');
        expect(parseFloat(styleValue(first, 'left') ?? '0')).toBeLessThan(400);
        expect(parseFloat(styleValue(second, 'left') ?? '0')).toBeLessThan(400);
        const capsuleRect = (element: HappyElement | null, width: number) => ({
            left: parseFloat(styleValue(element, 'left') ?? '0'),
            top: parseFloat(styleValue(element, 'top') ?? '0'),
            width,
            height: 18,
        });
        for (const capsule of [capsuleRect(first, 18), capsuleRect(second, 18)]) {
            for (const line of [firstLine, secondLine]) {
                expect(
                    capsule.left < line.left + line.width
                    && capsule.left + capsule.width > line.left
                    && capsule.top < line.top + line.height
                    && capsule.top + capsule.height > line.top,
                ).toBe(false);
            }
        }
    });

    test('uses each mark range start element direction in mixed-direction pages', () => {
        const page = mountPage(undefined, '<p style="direction:ltr">before left quote after</p><p style="direction:rtl">before right quote after</p>');
        const win = page.win;
        win.document.body.style.direction = 'rtl';
        Object.defineProperty(win, 'innerWidth', { configurable: true, value: 420 });
        Object.defineProperty(win.document.documentElement, 'clientWidth', { configurable: true, value: 420 });
        const rects = new Map<string, { left: number; top: number; width: number; height: number }>([
            ['before left quote after', { left: 30, top: 40, width: 300, height: 20 }],
            ['before right quote after', { left: 30, top: 90, width: 300, height: 20 }],
            ['left quote', { left: 60, top: 40, width: 60, height: 20 }],
            ['right quote', { left: 250, top: 90, width: 60, height: 20 }],
        ]);
        Object.defineProperty(win.Range.prototype, 'getClientRects', {
            configurable: true,
            value: function(this: HappyRange) {
                const rect = rects.get(this.toString());
                return rect ? [new win.DOMRect(rect.left, rect.top, rect.width, rect.height)] : [];
            },
        });
        Object.defineProperty(win.Range.prototype, 'getBoundingClientRect', {
            configurable: true,
            value: function(this: HappyRange) {
                const rect = rects.get(this.toString());
                return rect ? new win.DOMRect(rect.left, rect.top, rect.width, rect.height) : new win.DOMRect(0, 0, 0, 0);
            },
        });
        const stream = win.document.body.textContent ?? '';
        const anchorFor = (text: string) => {
            const start = stream.indexOf(text);
            return { text, prefix: stream.slice(Math.max(0, start - 32), start), suffix: stream.slice(start + text.length, start + text.length + 32), start };
        };
        page.send(htmlRenderMarksMessage([
            { id: 'ltr', anchor: anchorFor('left quote'), focused: false, number: 1, readOnly: false },
            { id: 'rtl', anchor: anchorFor('right quote'), focused: false, number: 2, readOnly: false },
        ]));
        expect(styleValue(win.document.querySelector('[data-oc-quote-capsule="ltr"]'), 'left')).toBe('60px');
        expect(styleValue(win.document.querySelector('[data-oc-quote-capsule="ltr"]'), 'top')).toBe('18px');
        expect(styleValue(win.document.querySelector('[data-oc-quote-capsule="rtl"]'), 'left')).toBe('292px');
        expect(styleValue(win.document.querySelector('[data-oc-quote-capsule="rtl"]'), 'top')).toBe('68px');
    });

    test('recomputes capsules on resize and layout attributes and after body replacement', async () => {
        const page = mountPage(undefined, '<p>before fix it now after</p>');
        const win = page.win;
        let rect = { left: 40, top: 40, width: 60, height: 20 };
        const rectFor = (text: string) => {
            if (text === 'fix it now') return rect;
            if (text === 'before fix it now after') return { left: 26, top: rect.top, width: 260, height: 20 };
            return null;
        };
        Object.defineProperty(win, 'innerWidth', { configurable: true, value: 340 });
        Object.defineProperty(win.document.documentElement, 'clientWidth', { configurable: true, value: 340 });
        Object.defineProperty(win.Range.prototype, 'getClientRects', {
            configurable: true,
            value: function(this: HappyRange) {
                const found = rectFor(this.toString());
                return found ? [new win.DOMRect(found.left, found.top, found.width, found.height)] : [];
            },
        });
        Object.defineProperty(win.Range.prototype, 'getBoundingClientRect', {
            configurable: true,
            value: function(this: HappyRange) {
                const found = rectFor(this.toString());
                return found ? new win.DOMRect(found.left, found.top, found.width, found.height) : new win.DOMRect(0, 0, 0, 0);
            },
        });
        const stream = win.document.body.textContent ?? '';
        const start = stream.indexOf('fix it now');
        const anchor = { text: 'fix it now', prefix: stream.slice(Math.max(0, start - 32), start), suffix: stream.slice(start + 10, start + 42), start };
        page.send(htmlRenderMarksMessage([{ id: 'mark', anchor, focused: false, number: 1, readOnly: false }]));
        expect(styleValue(win.document.querySelector('[data-oc-quote-capsule="mark"]'), 'top')).toBe('18px');

        rect = { left: 40, top: 100, width: 60, height: 20 };
        win.dispatchEvent(new win.Event('resize'));
        await settle();
        expect(styleValue(win.document.querySelector('[data-oc-quote-capsule="mark"]'), 'top')).toBe('78px');

        rect = { left: 40, top: 140, width: 60, height: 20 };
        win.document.querySelector('p')?.setAttribute('class', 'expanded');
        await settle();
        expect(styleValue(win.document.querySelector('[data-oc-quote-capsule="mark"]'), 'top')).toBe('118px');

        const newBody = win.document.createElement('body');
        newBody.innerHTML = '<p>before fix it now after</p>';
        win.document.documentElement.replaceChild(newBody, win.document.body);
        await settle();
        expect(win.document.querySelectorAll('[data-oc-quote-capsules]')).toHaveLength(1);
        expect(styleValue(win.document.querySelector('[data-oc-quote-capsule="mark"]'), 'top')).toBe('118px');
    });

    test('keeps separate page marks from overlapping when their candidates share a fallback area', () => {
        const page = mountPage(undefined, '<p>first line fills width</p><p>before alpha beta after</p><p>third line fills width</p>');
        const win = page.win;
        Object.defineProperty(win, 'innerWidth', { configurable: true, value: 140 });
        Object.defineProperty(win.document.documentElement, 'clientWidth', { configurable: true, value: 140 });
        const rects = new Map<string, { left: number; top: number; width: number; height: number }>([
            ['first line fills width', { left: 26, top: 40, width: 100, height: 20 }],
            ['before alpha beta after', { left: 26, top: 64, width: 100, height: 20 }],
            ['third line fills width', { left: 26, top: 88, width: 100, height: 20 }],
            ['alpha', { left: 26, top: 64, width: 30, height: 20 }],
            ['beta', { left: 30, top: 64, width: 30, height: 20 }],
        ]);
        Object.defineProperty(win.Range.prototype, 'getClientRects', {
            configurable: true,
            value: function(this: HappyRange) {
                const rect = rects.get(this.toString());
                return rect ? [new win.DOMRect(rect.left, rect.top, rect.width, rect.height)] : [];
            },
        });
        Object.defineProperty(win.Range.prototype, 'getBoundingClientRect', {
            configurable: true,
            value: function(this: HappyRange) {
                const rect = rects.get(this.toString());
                return rect ? new win.DOMRect(rect.left, rect.top, rect.width, rect.height) : new win.DOMRect(0, 0, 0, 0);
            },
        });
        const stream = win.document.body.textContent ?? '';
        const anchorFor = (text: string) => {
            const start = stream.indexOf(text);
            return { text, prefix: stream.slice(Math.max(0, start - 32), start), suffix: stream.slice(start + text.length, start + text.length + 32), start };
        };
        page.send(htmlRenderMarksMessage([
            { id: 'one', anchor: anchorFor('alpha'), focused: false, number: 1, readOnly: false },
            { id: 'two', anchor: anchorFor('beta'), focused: false, number: 2, readOnly: false },
        ]));
        const first = win.document.querySelector('[data-oc-quote-capsule="one"]');
        const second = win.document.querySelector('[data-oc-quote-capsule="two"]');
        expect(first).not.toBeNull();
        expect(second).not.toBeNull();
        const placed = [first, second].map((element) => ({
            left: parseFloat(styleValue(element, 'left') ?? '0'),
            top: parseFloat(styleValue(element, 'top') ?? '0'),
            width: parseFloat(styleValue(element, 'width') ?? '0'),
            height: 18,
        }));
        const [a, b] = placed;
        expect(a!.left < b!.left + b!.width && a!.left + a!.width > b!.left
            && a!.top < b!.top + b!.height && a!.top + a!.height > b!.top).toBe(false);
        expect(placed.every((rect) => rect.left >= 0 && rect.left + rect.width <= 140 && rect.top >= 0)).toBe(true);
    });

    test('keeps page capsules inside the page when the first line starts near the top', () => {
        const page = mountPage(undefined, '<p>before quoted text after</p>');
        const win = page.win;
        Object.defineProperty(win, 'innerWidth', { configurable: true, value: 120 });
        Object.defineProperty(win.document.documentElement, 'clientWidth', { configurable: true, value: 120 });
        const rects = new Map<string, { left: number; top: number; width: number; height: number }>([
            ['before quoted text after', { left: 10, top: 10, width: 108, height: 20 }],
            ['quoted text', { left: 40, top: 10, width: 50, height: 20 }],
        ]);
        Object.defineProperty(win.Range.prototype, 'getClientRects', {
            configurable: true,
            value: function(this: HappyRange) {
                const rect = rects.get(this.toString());
                return rect ? [new win.DOMRect(rect.left, rect.top, rect.width, rect.height)] : [];
            },
        });
        Object.defineProperty(win.Range.prototype, 'getBoundingClientRect', {
            configurable: true,
            value: function(this: HappyRange) {
                const rect = rects.get(this.toString());
                return rect ? new win.DOMRect(rect.left, rect.top, rect.width, rect.height) : new win.DOMRect(0, 0, 0, 0);
            },
        });
        const stream = win.document.body.textContent ?? '';
        const start = stream.indexOf('quoted text');
        const anchor = { text: 'quoted text', prefix: stream.slice(Math.max(0, start - 32), start), suffix: stream.slice(start + 11, start + 43), start };
        page.send(htmlRenderMarksMessage([{ id: 'top-mark', anchor, focused: false, number: 1, readOnly: false }]));
        const capsule = win.document.querySelector('[data-oc-quote-capsule="top-mark"]');
        expect(capsule).not.toBeNull();
        expect(styleValue(capsule, 'left')).toBe('40px');
        expect(styleValue(capsule, 'top')).toBe('34px');
        expect(parseFloat(styleValue(capsule, 'top') ?? '-1')).toBeGreaterThanOrEqual(0);
    });

    test('keeps a page capsule in bounds when full-width lines fill the content', () => {
        const lineCount = 37;
        const body = Array.from({ length: lineCount }, (_, index) => (
            `<p>${index === 18 ? 'before fix it now after' : `line ${index}`}</p>`
        )).join('');
        const page = mountPage(undefined, body);
        const win = page.win;
        Object.defineProperty(win, 'innerWidth', { configurable: true, value: 300 });
        Object.defineProperty(win.document.documentElement, 'clientWidth', { configurable: true, value: 300 });
        Object.defineProperty(win.document.documentElement, 'scrollHeight', { configurable: true, value: 800 });
        Object.defineProperty(win.document.documentElement, 'clientHeight', { configurable: true, value: 300 });
        const rectFor = (text: string) => {
            if (text === 'fix it now') return { left: 40, top: 396, width: 60, height: 20 };
            if (text === 'before fix it now after') return { left: 0, top: 396, width: 300, height: 18 };
            const match = /^line (\d+)$/.exec(text);
            return match ? { left: 0, top: Number(match[1]) * 22, width: 300, height: 18 } : null;
        };
        Object.defineProperty(win.Range.prototype, 'getClientRects', {
            configurable: true,
            value: function(this: HappyRange) {
                const rect = rectFor(this.toString());
                return rect ? [new win.DOMRect(rect.left, rect.top, rect.width, rect.height)] : [];
            },
        });
        Object.defineProperty(win.Range.prototype, 'getBoundingClientRect', {
            configurable: true,
            value: function(this: HappyRange) {
                const rect = rectFor(this.toString());
                return rect ? new win.DOMRect(rect.left, rect.top, rect.width, rect.height) : new win.DOMRect(0, 0, 0, 0);
            },
        });
        const stream = win.document.body.textContent ?? '';
        const start = stream.indexOf('fix it now');
        const anchor = { text: 'fix it now', prefix: stream.slice(Math.max(0, start - 32), start), suffix: stream.slice(start + 10, start + 42), start };
        page.send(htmlRenderMarksMessage([{ id: 'dense', anchor, focused: false, number: 1, readOnly: false }]));
        const capsule = win.document.querySelector('[data-oc-quote-capsule="dense"]');
        expect(capsule).not.toBeNull();
        const left = parseFloat(styleValue(capsule, 'left') ?? '-1');
        const top = parseFloat(styleValue(capsule, 'top') ?? '-1');
        expect(left).toBeGreaterThanOrEqual(0);
        expect(left + 18).toBeLessThanOrEqual(300);
        expect(top).toBeGreaterThanOrEqual(0);
        expect(top + 18).toBeLessThanOrEqual(800);
    });

    test('a visible number changes neither what a selection captures nor where its quote is found', async () => {
        const page = mountPage(undefined, '<p>intro words</p><p>same end</p><p>same end</p>');
        const { win } = page;
        Object.defineProperty(win.Range.prototype, 'getClientRects', { value: () => [new win.DOMRect(20, 60, 80, 20)] });
        page.send(htmlRenderMarksMessage([
            { id: 'draft', anchor: { text: 'intro', prefix: '', suffix: '', start: 0 }, focused: false, number: 12, readOnly: false },
        ]));
        expect(win.document.querySelector('[data-oc-quote-capsule="draft"]')?.textContent).toBe('12');

        const second = win.document.querySelectorAll('p')[2].firstChild!;
        const range = win.document.createRange();
        range.setStart(second, 0);
        range.setEnd(second, 'same end'.length);
        win.getSelection()?.addRange(range);
        win.document.dispatchEvent(new win.MouseEvent('mouseup', { bubbles: true }));
        await settle();
        const report = page.reports.filter((item) => item?.kind === 'selection').at(-1);
        if (report?.kind !== 'selection' || !report.anchor) throw new Error('no captured quote');
        const { anchor } = report;
        expect(anchor).toEqual({ text: 'same end', prefix: 'intro wordssame end', suffix: '', start: 19 });

        const expectSecond = (found: HappyRange[] | undefined) => {
            expect(found).toHaveLength(1);
            expect(found?.[0].startContainer === second).toBe(true);
        };
        page.send(htmlRenderRevealMessage(anchor));
        expectSecond(page.highlights.get('oc-chat-quote-flash'));

        page.send(htmlRenderMarksMessage([{ id: 'sent', anchor, focused: false, readOnly: true }]));
        expect(win.document.querySelector('[data-oc-quote-capsules]')).toBeNull();
        expectSecond(page.highlights.get('oc-chat-quote'));
        page.send(htmlRenderRevealMessage(anchor));
        expectSecond(page.highlights.get('oc-chat-quote-flash'));
    });

    test('an update far from the quote measures only the quoted line', async () => {
        const body = Array.from({ length: 400 }, (_, index) => `<p>paragraph ${index}</p>`).join('');
        const page = mountPage(undefined, body);
        const { win } = page;
        win.document.querySelectorAll('p').forEach((paragraph, index) => {
            paragraph.getBoundingClientRect = () => new win.DOMRect(0, index * 40, 300, 20);
        });
        const measured: string[] = [];
        Object.defineProperty(win.Range.prototype, 'getClientRects', {
            value: function (this: HappyRange) {
                const text = this.toString();
                measured.push(text);
                return [new win.DOMRect(0, Number(text.split(' ')[1]) * 40, 300, 20)];
            },
        });
        page.send(htmlRenderMarksMessage([
            { id: 'draft', anchor: { text: 'paragraph 3', prefix: 'paragraph 2', suffix: 'paragraph 4', start: 33 }, focused: false, number: 1, readOnly: false },
        ]));
        expect(win.document.querySelector('[data-oc-quote-capsule="draft"]')).not.toBeNull();
        expect(measured).not.toContain('paragraph 200');
        await settle();

        measured.length = 0;
        win.document.querySelectorAll('p')[390].setAttribute('class', 'live');
        await settle();
        expect(measured.length).toBeGreaterThan(0);
        expect([...new Set(measured)]).toEqual(['paragraph 3']);
    });

    test('flashes a quote the host asks to reveal', () => {
        const stream = page.win.document.body.textContent ?? '';
        const start = stream.indexOf('bold');
        page.send(htmlRenderRevealMessage({ text: 'bold text', prefix: stream.slice(0, start), suffix: stream.slice(start + 9, start + 41), start }));

        expect(page.highlights.get('oc-chat-quote-flash')?.[0]?.toString()).toBe('bold text');
    });

    test('drops its selection when the host clears it, without reporting that back', async () => {
        page.select('fix it now');
        await settle();
        const before = page.reports.length;

        page.send(htmlRenderClearSelectionMessage());
        page.win.document.dispatchEvent(new page.win.Event('selectionchange'));
        await settle();

        expect(page.win.getSelection().rangeCount).toBe(0);
        expect(page.reports.slice(before).filter((message) => message?.kind === 'selection')).toEqual([]);
    });

    test('editor focus and repeated clicks dismiss sibling menus without reporting or clearing editor text', async () => {
        const editable = mountPage(undefined, '<div contenteditable="true">editable text</div>');
        const field = editable.win.document.querySelector('div');
        if (!field) throw new Error('missing editable field');
        field.focus();
        expect(editable.reports.filter((message) => message?.kind === 'selection').at(-1))
            .toMatchObject({ text: '', dismiss: true });
        editable.select('editable text');
        await settle();
        const beforeClick = editable.reports.length;
        field.dispatchEvent(new editable.win.MouseEvent('mouseup', { bubbles: true }));
        await settle();
        expect(editable.reports.slice(beforeClick).filter((message) => message?.kind === 'selection'))
            .toEqual([{ kind: 'selection', text: '', rect: { top: 0, left: 0, width: 0, height: 0 }, dismiss: true }]);
        expect(editable.win.getSelection().toString()).toBe('editable text');

        const beforeClear = editable.reports.length;
        editable.send(htmlRenderClearSelectionMessage());
        editable.win.document.dispatchEvent(new editable.win.Event('selectionchange'));
        await settle();
        expect(editable.reports.slice(beforeClear).filter((message) => message?.kind === 'selection')).toEqual([]);
        expect(editable.win.getSelection().toString()).toBe('editable text');
    });

    test('leaves editable selections to the page and preserves them on host clear', async () => {
        const editable = mountPage(undefined, '<div contenteditable="true">editable text</div>');
        const field = editable.win.document.querySelector('div');
        if (!field) throw new Error('missing editable field');
        field.focus();
        editable.select('editable text');
        await settle();

        expect(editable.reports.filter((message) => message?.kind === 'selection'))
            .toEqual([{ kind: 'selection', text: '', rect: { top: 0, left: 0, width: 0, height: 0 }, dismiss: true }]);
        editable.send(htmlRenderClearSelectionMessage());
        expect(editable.win.getSelection().toString()).toBe('editable text');
    });

    for (const tag of ['input', 'textarea']) {
        test(`clears the previous page report when an ${tag} takes focus`, async () => {
            const editable = mountPage(undefined, `<p>page text</p><${tag}></${tag}>`);
            editable.select('page text');
            await settle();
            const field = editable.win.document.querySelector(tag);
            if (!(field instanceof editable.win.HTMLElement)) throw new Error('missing text control');
            field.focus();
            editable.win.document.dispatchEvent(new editable.win.Event('selectionchange'));
            await settle();

            const reports = editable.reports.filter((message) => message?.kind === 'selection');
            expect(reports.at(-1)).toMatchObject({ kind: 'selection', text: '' });
            editable.send(htmlRenderClearSelectionMessage());
            expect(editable.win.getSelection().toString()).toBe('page text');
        });
    }

    for (const type of ['checkbox', 'radio']) {
        test(`keeps the page report when a ${type} takes focus, while a text input still dismisses`, async () => {
            const editable = mountPage(undefined, `<p>page text</p><input type="${type}"><input type="text">`);
            editable.select('page text');
            await settle();
            const before = editable.reports.length;
            const control = editable.win.document.querySelector(`input[type="${type}"]`);
            if (!(control instanceof editable.win.HTMLElement)) throw new Error('missing control');
            control.focus();
            control.dispatchEvent(new editable.win.MouseEvent('mouseup', { bubbles: true }));
            await settle();

            const reports = editable.reports.slice(before).filter((message) => message?.kind === 'selection');
            expect(reports.every((message) => message?.kind === 'selection' && message.text === 'page text' && !message.dismiss)).toBe(true);
            editable.send(htmlRenderClearSelectionMessage());
            expect(editable.win.getSelection().rangeCount).toBe(0);

            editable.select('page text');
            await settle();
            const field = editable.win.document.querySelector('input[type="text"]');
            if (!(field instanceof editable.win.HTMLElement)) throw new Error('missing text input');
            field.focus();
            expect(editable.reports.filter((message) => message?.kind === 'selection').at(-1))
                .toMatchObject({ text: '', dismiss: true });
        });
    }

    test('a checkbox inside editable content is not an editor', async () => {
        const editable = mountPage(undefined, '<p>page text</p><div contenteditable="true"><input type="checkbox"></div>');
        const control = editable.win.document.querySelector('input');
        if (!control) throw new Error('missing checkbox');
        // Chromium reports a control inside an editable ancestor as editable.
        Object.defineProperty(control, 'isContentEditable', { value: true, configurable: true });
        editable.select('page text');
        await settle();
        const before = editable.reports.length;
        control.focus();
        await settle();

        expect(editable.reports.slice(before).filter((message) => message?.kind === 'selection' && message.dismiss)).toEqual([]);
        editable.send(htmlRenderClearSelectionMessage());
        expect(editable.win.getSelection().rangeCount).toBe(0);
    });

    test('dismisses when focus moves to an editor within the same open shadow root', () => {
        const editable = mountPage(undefined, '<p>page text</p><div id="host"></div>');
        const host = editable.win.document.getElementById('host');
        if (!host) throw new Error('missing shadow host');
        const root = host.attachShadow({ mode: 'open' });
        const button = editable.win.document.createElement('button');
        const field = editable.win.document.createElement('input');
        root.append(button, field);

        button.focus();
        field.focus();
        const before = editable.reports.length;
        // A browser stops this focusin at the root: both ends retarget to the host.
        field.dispatchEvent(new editable.win.FocusEvent('focusin', { bubbles: true, composed: false }));

        expect(editable.reports.slice(before).filter((message) => message?.kind === 'selection').at(-1))
            .toMatchObject({ text: '', dismiss: true });
    });

    test('leaves selections alone when an editor in nested open shadow roots takes focus', async () => {
        const editable = mountPage(undefined, '<p>page text</p><div id="host"></div>');
        const host = editable.win.document.getElementById('host');
        if (!host) throw new Error('missing shadow host');
        const outer = host.attachShadow({ mode: 'open' });
        const innerHost = editable.win.document.createElement('div');
        outer.append(innerHost);
        const inner = innerHost.attachShadow({ mode: 'open' });
        const field = editable.win.document.createElement('div');
        field.contentEditable = 'true';
        field.textContent = 'editable text';
        inner.append(field);

        editable.select('page text');
        await settle();
        field.focus();
        expect(editable.win.document.activeElement).toBe(host);
        expect(outer.activeElement).toBe(innerHost);
        expect(inner.activeElement).toBe(field);
        editable.win.document.dispatchEvent(new editable.win.Event('selectionchange'));
        await settle();

        expect(editable.reports.filter((message) => message?.kind === 'selection').at(-1))
            .toMatchObject({ kind: 'selection', text: '' });
        const range = editable.win.document.createRange();
        range.selectNodeContents(field);
        const selection = editable.win.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        expect(selection.toString()).toBe('editable text');
        editable.send(htmlRenderClearSelectionMessage());
        expect(selection.toString()).toBe('editable text');
    });

    test('passes Escape on only while a reported selection stands and the page left the key alone', async () => {
        const press = () => {
            const event = new page.win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
            // A key the user pressed; the bootstrap ignores synthetic ones.
            Object.defineProperty(event, 'isTrusted', { value: true });
            page.win.document.body.dispatchEvent(event);
        };
        const escapes = () => page.reports.filter((message) => message?.kind === 'selection-escape').length;

        // No selection: Escape is the page's own.
        press();
        expect(escapes()).toBe(0);

        page.select('fix it now');
        await settle();
        press();
        expect(escapes()).toBe(1);

        // The page's own script took the key.
        const takeIt = (event: HappyEvent) => event.preventDefault();
        page.win.document.addEventListener('keydown', takeIt);
        press();
        expect(escapes()).toBe(1);
        page.win.document.removeEventListener('keydown', takeIt);

        // Once the host clears the selection, Escape is the page's own again.
        page.send(htmlRenderClearSelectionMessage());
        press();
        expect(escapes()).toBe(1);
    });

    test('reports a wheel up and a vertical swipe the page left alone, for the chat around it', () => {
        const { win } = page;
        const user = <T extends HappyEvent>(event: T): T => {
            // A gesture the user made; the bootstrap ignores synthetic ones.
            Object.defineProperty(event, 'isTrusted', { value: true });
            return event;
        };
        const wheel = (target: HappyNode, deltaY: number) => target.dispatchEvent(user(new win.WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true })));
        const touch = (type: string, x: number, y: number) => {
            const event = user(new win.Event(type, { bubbles: true, cancelable: true }));
            Object.defineProperty(event, 'touches', { value: [{ clientX: x, clientY: y }] });
            win.document.body.dispatchEvent(event);
        };
        const scrolls = () => page.reports.flatMap((report) => (report?.kind === 'scroll' ? [report.direction] : []));

        wheel(win.document.body, -40);
        wheel(win.document.body, 40);
        expect(scrolls()).toEqual(['up']);

        // A box in the page with room above takes the wheel itself.
        win.document.body.insertAdjacentHTML('beforeend', '<div id="box" style="overflow-y:auto"><p id="inner">rows</p></div>');
        const box = win.document.getElementById('box');
        const inner = win.document.getElementById('inner');
        if (!box || !inner) throw new Error('no box');
        Object.defineProperty(box, 'scrollTop', { value: 30, configurable: true });
        wheel(inner, -40);
        expect(scrolls()).toEqual(['up']);

        // The page's own script took the wheel.
        const takeIt = (event: HappyEvent) => event.preventDefault();
        win.document.addEventListener('wheel', takeIt);
        wheel(win.document.body, -40);
        win.document.removeEventListener('wheel', takeIt);
        expect(scrolls()).toEqual(['up']);

        // A finger dragging down moves toward older content, up toward newer;
        // a sideways swipe is no scroll.
        touch('touchstart', 100, 100);
        touch('touchmove', 101, 130);
        touch('touchmove', 102, 90);
        touch('touchmove', 140, 92);
        expect(scrolls()).toEqual(['up', 'up', 'down']);
    });

    test('ignores host messages that do not come from its parent', () => {
        const stream = page.win.document.body.textContent ?? '';
        const start = stream.indexOf('bold');
        page.win.dispatchEvent(new page.win.MessageEvent('message', {
            data: htmlRenderRevealMessage({ text: 'bold', prefix: stream.slice(0, start), suffix: stream.slice(start + 4, start + 36), start }),
            source: new Window(),
        }));

        expect(page.highlights.size).toBe(0);
    });
});

describe('the page height', () => {
    test('settles on one height with a tooltip parked below the page\'s last block', () => {
        // The page from #4940: its tooltip, hidden and positioned absolutely
        // with no offsets, sits at the end of the page and reaches past the
        // root's box. happy-dom has no layout, so the boxes are given: the
        // root is 492 px tall, the tooltip ends at 509 px, and like a real
        // root the scroll height never drops below the frame's own height.
        // The tooltip is the body's child: happy-dom computes no `overflow`,
        // so a wrapper around it would count as a box that clips.
        const page = mountPage(undefined, '<p>Chart and table</p><div id="tip" style="position:absolute"></div>');
        const { win } = page;
        const root = win.document.documentElement;
        let frameHeight = 48;
        const box = (top: number, height: number) => new win.DOMRect(0, top, 600, height);
        Object.defineProperty(win, 'innerHeight', { get: () => frameHeight, configurable: true });
        Object.defineProperty(root, 'clientHeight', { get: () => frameHeight, configurable: true });
        Object.defineProperty(root, 'scrollHeight', { get: () => Math.max(frameHeight, 509), configurable: true });
        root.getBoundingClientRect = () => box(0, 492);
        const tip = win.document.getElementById('tip');
        if (!tip) throw new Error('no tooltip');
        tip.getBoundingClientRect = () => box(491, 18);

        // The host gives the frame each height the page reports, and the
        // page measures again when its frame resizes.
        const sizes = () => page.reports.flatMap((report) => (report?.kind === 'size' ? [report.height] : []));
        for (let round = 0; round < 6; round += 1) {
            frameHeight = sizes().at(-1) ?? frameHeight;
            win.dispatchEvent(new win.Event('resize'));
        }

        expect(sizes()).toEqual([509]);
    });

    test('settles on one height with a block taller than the box it sits in', () => {
        // A sketch from a real session: a 16:9 picture 237 px tall inside a
        // 200 px box ran 4 px past the root's 300 px box. The body's own
        // scroll height reaches the picture's end whatever the frame's height.
        const page = mountPage(undefined, '<div style="height:200px"><div style="height:237px"></div></div>');
        const { win } = page;
        const root = win.document.documentElement;
        const body = win.document.body;
        let frameHeight = 48;
        Object.defineProperty(win, 'innerHeight', { get: () => frameHeight, configurable: true });
        Object.defineProperty(root, 'clientHeight', { get: () => frameHeight, configurable: true });
        Object.defineProperty(root, 'scrollHeight', { get: () => Math.max(frameHeight, 304), configurable: true });
        Object.defineProperty(body, 'scrollHeight', { get: () => 304, configurable: true });
        root.getBoundingClientRect = () => new win.DOMRect(0, 0, 600, 300);
        body.getBoundingClientRect = () => new win.DOMRect(0, 0, 600, 300);

        const sizes = () => page.reports.flatMap((report) => (report?.kind === 'size' ? [report.height] : []));
        for (let round = 0; round < 6; round += 1) {
            frameHeight = sizes().at(-1) ?? frameHeight;
            win.dispatchEvent(new win.Event('resize'));
        }

        expect(sizes()).toEqual([304]);
    });

    test('counts the body\'s scroll height at the page\'s own zoom', () => {
        // `body{zoom:.5}` around a 400 px block: the body is drawn 200 px
        // tall, while its layout and scroll heights stay at 400.
        const page = mountPage(undefined, '<div style="height:400px"></div>');
        const { win } = page;
        const root = win.document.documentElement;
        const body = win.document.body;
        let frameHeight = 48;
        Object.defineProperty(win, 'innerHeight', { get: () => frameHeight, configurable: true });
        Object.defineProperty(root, 'clientHeight', { get: () => frameHeight, configurable: true });
        Object.defineProperty(root, 'scrollHeight', { get: () => Math.max(frameHeight, 200), configurable: true });
        Object.defineProperty(body, 'scrollHeight', { get: () => 400, configurable: true });
        Object.defineProperty(body, 'offsetHeight', { get: () => 400, configurable: true });
        root.getBoundingClientRect = () => new win.DOMRect(0, 0, 600, 200);
        body.getBoundingClientRect = () => new win.DOMRect(0, 0, 300, 200);

        const sizes = () => page.reports.flatMap((report) => (report?.kind === 'size' ? [report.height] : []));
        for (let round = 0; round < 6; round += 1) {
            frameHeight = sizes().at(-1) ?? frameHeight;
            win.dispatchEvent(new win.Event('resize'));
        }

        expect(sizes()).toEqual([200]);
    });

    test('adds the horizontal scrollbar\'s height under a page wider than its frame', () => {
        // A 300 px page wider than its frame: the bar takes 10 px off the
        // root's client height whatever the frame's height.
        const page = mountPage(undefined, '<div style="width:1100px;height:300px"></div>');
        const { win } = page;
        const root = win.document.documentElement;
        let frameHeight = 48;
        Object.defineProperty(win, 'innerHeight', { get: () => frameHeight, configurable: true });
        Object.defineProperty(root, 'clientHeight', { get: () => frameHeight - 10, configurable: true });
        Object.defineProperty(root, 'scrollHeight', { get: () => Math.max(frameHeight - 10, 300), configurable: true });
        root.getBoundingClientRect = () => new win.DOMRect(0, 0, 600, 300);

        const sizes = () => page.reports.flatMap((report) => (report?.kind === 'size' ? [report.height] : []));
        for (let round = 0; round < 6; round += 1) {
            frameHeight = sizes().at(-1) ?? frameHeight;
            win.dispatchEvent(new win.Event('resize'));
        }

        expect(sizes()).toEqual([310]);
        expect(root.style.overflowY).toBe('hidden');
    });

    test('settles on one height with a wide page sized to its frame', () => {
        // `body{min-height:100vh}` around 80 px of content wider than the
        // frame: the body is as tall as the frame, scrollbar room included,
        // so each bar height added under it grew the page by as much.
        const page = mountPage(undefined, '<div style="width:1100px;height:80px"></div>');
        const { win } = page;
        const root = win.document.documentElement;
        let frameHeight = 48;
        const pageHeight = () => Math.max(frameHeight, 80);
        Object.defineProperty(win, 'innerHeight', { get: () => frameHeight, configurable: true });
        Object.defineProperty(root, 'clientHeight', { get: () => frameHeight - 10, configurable: true });
        Object.defineProperty(root, 'scrollHeight', { get: () => pageHeight(), configurable: true });
        root.getBoundingClientRect = () => new win.DOMRect(0, 0, 600, pageHeight());

        const sizes = () => page.reports.flatMap((report) => (report?.kind === 'size' ? [report.height] : []));
        for (let round = 0; round < 6; round += 1) {
            frameHeight = sizes().at(-1) ?? frameHeight;
            win.dispatchEvent(new win.Event('resize'));
        }

        expect(sizes()).toEqual([90]);
    });

    const barRoundingCases: Array<[number, number[]]> = [[48, [515]], [49, [514, 515]]];
    for (const [startHeight, expected] of barRoundingCases) {
        test(`settles on one height when rounding changes the scrollbar's height with the frame (from ${startHeight} px)`, () => {
            // A 505 px page wider than its frame at 175%: the window's and the
            // root's heights are rounded, so the 10 px bar reads 9 at odd frame
            // heights and 10 at even ones.
            const page = mountPage(undefined, '<div style="width:1100px;height:505px"></div>');
            const { win } = page;
            const root = win.document.documentElement;
            let frameHeight = startHeight;
            Object.defineProperty(win, 'innerHeight', { get: () => frameHeight, configurable: true });
            Object.defineProperty(root, 'clientHeight', { get: () => frameHeight - (frameHeight % 2 ? 9 : 10), configurable: true });
            Object.defineProperty(root, 'scrollHeight', { get: () => Math.max(frameHeight - (frameHeight % 2 ? 9 : 10), 505), configurable: true });
            root.getBoundingClientRect = () => new win.DOMRect(0, 0, 600, 505);

            const sizes = () => page.reports.flatMap((report) => (report?.kind === 'size' ? [report.height] : []));
            for (let round = 0; round < 6; round += 1) {
                frameHeight = sizes().at(-1) ?? frameHeight;
                win.dispatchEvent(new win.Event('resize'));
            }

            expect(sizes()).toEqual(expected);
        });
    }

    test('sizes again when the scrollbar appears without the root resizing', async () => {
        const page = mountPage(undefined, '<div id="row" style="height:300px"></div>');
        const { win } = page;
        // Let the page finish loading first, as it does in a browser before its
        // own script changes anything; its load handler measures too.
        await settle();
        page.reports.length = 0;
        const root = win.document.documentElement;
        let bar = 0;
        Object.defineProperty(win, 'innerHeight', { get: () => 300, configurable: true });
        Object.defineProperty(root, 'clientHeight', { get: () => 300 - bar, configurable: true });
        Object.defineProperty(root, 'scrollHeight', { get: () => 300, configurable: true });
        root.getBoundingClientRect = () => new win.DOMRect(0, 0, 600, 300);
        win.dispatchEvent(new win.Event('resize'));

        // The page's script makes a row wider than the frame.
        bar = 10;
        win.document.getElementById('row')?.setAttribute('style', 'width:1100px;height:300px');
        await settle();

        const sizes = page.reports.flatMap((report) => (report?.kind === 'size' ? [report.height] : []));
        expect(sizes).toEqual([300, 310]);
    });

    // The heights the chat shows, and every height the frame is given: those
    // plus the taller ones a page tries while the chat keeps its height.
    const shownHeights = (page: ReturnType<typeof mountPage>) => page.reports.flatMap((report) => (report?.kind === 'size' ? [report.height] : []));
    const askedHeights = (page: ReturnType<typeof mountPage>) => page.reports.flatMap((report) => (report?.kind === 'size' || report?.kind === 'try-size' ? [report.height] : []));

    // A box as tall as the frame (`height:100vh;overflow:auto`) holding 349 px
    // of content, or one of a fixed 200 px height around the same content.
    const mountScroller = (fixedHeight?: number) => {
        const page = mountPage(undefined, '<div id="screen" style="overflow-y:auto"><div style="height:349px"></div></div>');
        const { win } = page;
        const root = win.document.documentElement;
        const screen = win.document.getElementById('screen');
        if (!screen) throw new Error('no scroller');
        let frameHeight = 48;
        const boxHeight = () => fixedHeight ?? frameHeight;
        Object.defineProperty(win, 'innerHeight', { get: () => frameHeight, configurable: true });
        Object.defineProperty(root, 'clientHeight', { get: () => frameHeight, configurable: true });
        Object.defineProperty(root, 'scrollHeight', { get: () => Math.max(frameHeight, boxHeight()), configurable: true });
        root.getBoundingClientRect = () => new win.DOMRect(0, 0, 600, boxHeight());
        Object.defineProperty(screen, 'clientHeight', { get: () => boxHeight(), configurable: true });
        Object.defineProperty(screen, 'scrollHeight', { get: () => Math.max(boxHeight(), 349), configurable: true });
        screen.getBoundingClientRect = () => new win.DOMRect(0, 0, 600, boxHeight());

        win.dispatchEvent(new win.Event('resize'));
        for (let round = 0; round < 6; round += 1) {
            frameHeight = askedHeights(page).at(-1) ?? frameHeight;
            win.dispatchEvent(new win.Event('resize'));
        }
        return { sizes: shownHeights(page), root };
    };

    test('grows to the content of a box that scrolls the whole frame', () => {
        const { sizes, root } = mountScroller();
        expect(sizes).toEqual([349]);
        expect(root.style.overflowY).toBe('hidden');
    });

    test('keeps a fixed-height scroll box at its own height', () => {
        const { sizes } = mountScroller(200);
        // The box spans the frame once the frame fits it; tried taller once,
        // it does not follow, and the chat never sees the try.
        expect(new Set(sizes)).toEqual(new Set([200]));
    });

    // An app shell (`height:100vh`) with a 44 px header above a scroller that
    // holds 356 px of content. `scrollerHeight` says how the scroller follows
    // the frame, and `cap` is the tallest frame the host gives.
    const mountShell = (scrollerHeight: (frameHeight: number) => number, { fillsFrame = true, cap = Infinity, startHeight = 48 } = {}) => {
        const page = mountPage(undefined, '<header></header><div id="list" style="overflow-y:auto"></div>');
        const { win } = page;
        const root = win.document.documentElement;
        const list = win.document.getElementById('list');
        if (!list) throw new Error('no scroller');
        let frameHeight = startHeight;
        let content = 356;
        const listHeight = () => scrollerHeight(frameHeight);
        const pageHeight = () => (fillsFrame ? frameHeight : 44 + listHeight());
        Object.defineProperty(win, 'innerHeight', { get: () => frameHeight, configurable: true });
        Object.defineProperty(root, 'clientHeight', { get: () => frameHeight, configurable: true });
        Object.defineProperty(root, 'scrollHeight', { get: () => Math.max(frameHeight, pageHeight()), configurable: true });
        root.getBoundingClientRect = () => new win.DOMRect(0, 0, 600, pageHeight());
        Object.defineProperty(list, 'clientHeight', { get: listHeight, configurable: true });
        Object.defineProperty(list, 'scrollHeight', { get: () => Math.max(listHeight(), content), configurable: true });
        list.getBoundingClientRect = () => new win.DOMRect(0, 44, 600, listHeight());

        const settleFrame = () => {
            win.dispatchEvent(new win.Event('resize'));
            for (let round = 0; round < 10; round += 1) {
                frameHeight = Math.min(cap, askedHeights(page).at(-1) ?? frameHeight);
                win.dispatchEvent(new win.Event('resize'));
            }
        };
        settleFrame();
        return {
            sizes: () => shownHeights(page),
            asked: () => askedHeights(page),
            settleFrame,
            setContent: (height: number) => { content = height; },
            setCap: (height: number) => { cap = height; },
            // The page answers in its next frame, once a chat shown again has layout.
            askForSize: async () => {
                page.send(htmlRenderReportSizeMessage());
                await new Promise((resolve) => win.requestAnimationFrame(resolve));
            },
            giveFrame: (height: number) => {
                frameHeight = height;
                win.dispatchEvent(new win.Event('resize'));
            },
        };
    };

    test('grows to the content of a scroller below a header', () => {
        const shell = mountShell((frame) => frame - 44);
        expect(shell.sizes()).toEqual([400]);

        shell.setContent(500);
        shell.settleFrame();
        expect(shell.sizes()).toEqual([400, 544]);
    });

    test('grows from a saved height that no longer shows all of its panel', () => {
        // Reopened at its saved height in a narrower chat, where cards wrap.
        const shell = mountShell((frame) => frame - 44, { startHeight: 300 });
        expect(shell.sizes()).toEqual([400]);
    });

    test('does not report back a height the host gave a page that fills its frame', () => {
        // Two heights on their way to the host at once were each confirmed in
        // turn, and full screen swung between them without end.
        const shell = mountShell((frame) => frame - 44);
        const settled = shell.asked().length;
        for (const height of [797, 428, 797, 428]) shell.giveFrame(height);
        expect(shell.asked()).toHaveLength(settled);
    });

    test('sends its height again when the host asks, though it has not changed', async () => {
        const shell = mountShell((frame) => frame - 44);
        expect(shell.sizes()).toEqual([400]);
        await shell.askForSize();
        expect(shell.sizes()).toEqual([400, 400]);
    });

    test('corrects the host when the content shrinks and returns before the frame resizes', () => {
        const page = mountPage(undefined, '<p>Rows</p>');
        const { win } = page;
        const root = win.document.documentElement;
        let frameHeight = 500;
        let content = 500;
        Object.defineProperty(win, 'innerHeight', { get: () => frameHeight, configurable: true });
        Object.defineProperty(root, 'clientHeight', { get: () => frameHeight, configurable: true });
        Object.defineProperty(root, 'scrollHeight', { get: () => Math.max(frameHeight, content), configurable: true });
        root.getBoundingClientRect = () => new win.DOMRect(0, 0, 600, content);
        const measure = () => win.dispatchEvent(new win.Event('resize'));

        measure();
        content = 100;
        measure();
        content = 500;
        measure();
        // The host now applies the 100 px it was told in between.
        frameHeight = 100;
        measure();
        expect(shownHeights(page)).toEqual([500, 100, 500]);
    });

    for (const listHeight of [60, 160]) {
        test(`never shows a taller frame tried for a fixed ${listHeight} px list`, () => {
            const shell = mountShell(() => listHeight, { fillsFrame: false });
            expect(Math.max(...shell.asked())).toBeGreaterThan(44 + listHeight);
            expect(new Set(shell.sizes())).toEqual(new Set([44 + listHeight]));

            const settled = shell.asked().length;
            shell.settleFrame();
            expect(shell.asked()).toHaveLength(settled);
        });
    }

    test('stops asking for a taller frame than the host gives once nothing is hidden', () => {
        const shell = mountShell((frame) => frame - 44, { cap: 300 });
        expect(shell.asked().at(-1)).toBeGreaterThan(300);

        shell.setContent(100);
        shell.settleFrame();
        expect(shell.sizes().at(-1)).toBe(300);
    });

    test('grows to its content after the host shrinks a capped frame and gives the room back', () => {
        const shell = mountShell((frame) => frame - 44, { cap: 300 });
        shell.setCap(250);
        shell.settleFrame();
        shell.setCap(2000);
        shell.settleFrame();
        expect(shell.sizes().at(-1)).toBe(400);
    });

    for (const bar of [0, 10]) {
        test(`keeps a grown box's height when measured again before the frame resizes (${bar}px scrollbar)`, () => {
            const page = mountPage(undefined, '<div id="screen" style="overflow-y:auto"><div style="height:349px"></div></div>');
            const { win } = page;
            const root = win.document.documentElement;
            const screen = win.document.getElementById('screen');
            if (!screen) throw new Error('no scroller');
            Object.defineProperty(win, 'innerHeight', { get: () => 48, configurable: true });
            Object.defineProperty(root, 'clientHeight', { get: () => 48 - bar, configurable: true });
            Object.defineProperty(root, 'scrollHeight', { get: () => 48 - bar, configurable: true });
            root.getBoundingClientRect = () => new win.DOMRect(0, 0, 600, 48);
            Object.defineProperty(screen, 'clientHeight', { get: () => 48, configurable: true });
            Object.defineProperty(screen, 'scrollHeight', { get: () => 349, configurable: true });
            screen.getBoundingClientRect = () => new win.DOMRect(0, 0, 600, 48);

            // The page's load measures it again while the host has not yet
            // given the frame the height it reported.
            win.dispatchEvent(new win.Event('resize'));
            win.dispatchEvent(new win.Event('load'));

            expect(askedHeights(page)).toEqual([349 + bar]);
        });
    }

    test('settles on one height with content sized to the frame at a fractional display scale', () => {
        // `body{min-height:100vh}` at 175%: the frame snaps to device pixels,
        // so the page measures a fraction above whatever height it is given.
        const page = mountPage(undefined, '<p>Sized to the frame</p>');
        const { win } = page;
        const root = win.document.documentElement;
        let frameHeight = 387;
        const pageHeight = () => frameHeight + 0.43;
        Object.defineProperty(win, 'innerHeight', { get: () => frameHeight, configurable: true });
        Object.defineProperty(root, 'clientHeight', { get: () => frameHeight, configurable: true });
        Object.defineProperty(root, 'scrollHeight', { get: () => frameHeight, configurable: true });
        root.getBoundingClientRect = () => new win.DOMRect(0, 0, 600, pageHeight());

        const sizes = () => page.reports.flatMap((report) => (report?.kind === 'size' ? [report.height] : []));
        for (let round = 0; round < 6; round += 1) {
            frameHeight = sizes().at(-1) ?? frameHeight;
            win.dispatchEvent(new win.Event('resize'));
        }

        expect(sizes()).toEqual([387]);
    });
});

describe('the page scrollbar', () => {
    test('is marked shown while the host says the pointer is over the frame', () => {
        const page = mountPage();
        const root = page.win.document.documentElement;

        page.send(htmlRenderPointerMessage(true));
        expect(root.hasAttribute('data-oc-pointer')).toBe(true);
        page.send(htmlRenderPointerMessage(false));
        expect(root.hasAttribute('data-oc-pointer')).toBe(false);
    });
});

describe('clicking images inside a rendered page', () => {
    const markLoaded = (img: HappyElement | null, loaded: boolean) => {
        if (!img) return;
        Object.defineProperty(img, 'complete', { value: loaded, configurable: true });
        Object.defineProperty(img, 'naturalWidth', { value: loaded ? 800 : 0, configurable: true });
    };

    test('opens the clicked raster data image with the page gallery, skipping interactive, remote, hidden, and unloaded images', () => {
        const body = [
            '<img id="a" src="data:image/png;base64,AA==" alt="First shot" />',
            '<a href="https://example.test"><img id="linked" src="data:image/png;base64,AA==" alt="Link" /></a>',
            '<button type="button"><img id="btn" src="data:image/png;base64,AA==" alt="Btn" /></button>',
            '<div class="oc-option"><img id="opt" src="data:image/png;base64,AA==" alt="Opt" /></div>',
            '<div role="option"><img id="aria-opt" src="data:image/png;base64,AA==" alt="Picker" /></div>',
            '<div role="radio"><img id="aria-radio" src="data:image/png;base64,AA==" alt="Radio" /></div>',
            '<div role="tab"><img id="aria-tab" src="data:image/png;base64,AA==" alt="Tab" /></div>',
            '<div tabindex="0"><img id="focus-card" src="data:image/png;base64,AA==" alt="Card" /></div>',
            '<img id="remote" src="https://example.test/remote.png" alt="Remote" />',
            '<img id="hidden" aria-hidden="true" src="data:image/png;base64,AA==" alt="Hidden" />',
            '<img id="broken" src="data:image/png;base64,AA==" alt="Broken" />',
            '<img id="b" src="data:image/webp;base64,UklGRg==" title="Second shot" />',
        ].join('');
        const page = mountPage(undefined, body);
        const { win } = page;
        for (const id of ['a', 'linked', 'btn', 'opt', 'aria-opt', 'aria-radio', 'aria-tab', 'focus-card', 'remote', 'hidden', 'b']) {
            markLoaded(win.document.getElementById(id), true);
        }
        markLoaded(win.document.getElementById('broken'), false);

        const openImageReports = () => page.reports.filter((report) => report?.kind === 'open-image');

        for (const id of ['linked', 'btn', 'opt', 'aria-opt', 'aria-radio', 'aria-tab', 'focus-card', 'remote', 'hidden', 'broken']) {
            win.document.getElementById(id)?.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
        }
        expect(openImageReports()).toEqual([]);

        win.document.getElementById('b')?.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
        expect(openImageReports()).toEqual([{
            kind: 'open-image',
            images: [
                { src: 'data:image/png;base64,AA==', title: 'First shot' },
                { src: 'data:image/webp;base64,UklGRg==', title: 'Second shot' },
            ],
            index: 1,
        }]);
    });

    test('respects defaultPrevented from page click handlers on img, document, and window, and stopPropagation', () => {
        const page = mountPage(undefined, '<img id="pic" src="data:image/png;base64,AA==" alt="Custom" />');
        const { win } = page;
        const pic = win.document.getElementById('pic');
        markLoaded(pic, true);
        expect(win.document.documentElement.hasAttribute('data-oc-image-preview')).toBe(true);

        const openReports = () => page.reports.filter((report) => report?.kind === 'open-image');
        const clickPic = () => pic?.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));

        const prevent = (event: HappyEvent) => event.preventDefault();
        const stop = (event: HappyEvent) => event.stopPropagation();

        pic?.addEventListener('click', prevent);
        clickPic();
        pic?.removeEventListener('click', prevent);
        expect(openReports()).toEqual([]);

        win.document.addEventListener('click', prevent);
        clickPic();
        win.document.removeEventListener('click', prevent);
        expect(openReports()).toEqual([]);

        win.addEventListener('click', prevent);
        clickPic();
        win.removeEventListener('click', prevent);
        expect(openReports()).toEqual([]);

        pic?.addEventListener('click', stop);
        clickPic();
        pic?.removeEventListener('click', stop);
        expect(openReports()).toEqual([]);

        clickPic();
        expect(openReports()).toHaveLength(1);
    });

    test('does not open a clicked image removed by the page click handler', () => {
        const page = mountPage(undefined, '<img id="pic" src="data:image/png;base64,AA==" />');
        const { win } = page;
        const pic = win.document.getElementById('pic');
        if (!pic) throw new Error('Expected image');
        markLoaded(pic, true);
        pic.addEventListener('click', () => pic.remove());

        pic.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));

        expect(page.reports.filter((report) => report?.kind === 'open-image')).toEqual([]);
    });

    test('registers a direct click listener on initial and dynamically loaded images for Mobile WebKit taps', () => {
        const page = mountPage(undefined, '<img id="init" src="data:image/png;base64,AA==" alt="Initial" />');
        const { win } = page;
        const registered: string[] = [];
        const proto = win.HTMLImageElement.prototype;
        const originalAdd = proto.addEventListener;
        const addSpy: typeof originalAdd = function addSpy(this: typeof proto, type, listener, options) {
            if (type === 'click') registered.push(this.id);
            return originalAdd.call(this, type, listener, options);
        };
        proto.addEventListener = addSpy;
        try {
            win.document.dispatchEvent(new win.Event('DOMContentLoaded'));
            const dynamicImg = win.document.createElement('img');
            dynamicImg.id = 'dyn';
            dynamicImg.setAttribute('src', 'data:image/png;base64,AA==');
            win.document.body.append(dynamicImg);
            dynamicImg.dispatchEvent(new win.Event('load'));
            expect(registered).toContain('init');
            expect(registered).toContain('dyn');
        } finally {
            proto.addEventListener = originalAdd;
        }
    });
});

describe('a page that waits for an answer', () => {
    test('still submits beside the selection bootstrap, and settles on the host\'s reply', async () => {
        const page = mountPage({ waiting: true, answer: null });

        // The page's own script, as an option's click handler would run it.
        page.run('window.openchamber.submit({layout:"b"},"Layout B").then(function(){window.parent.postMessage({type:"test:sent",answer:window.openchamber.answer},"*");});');
        expect(page.reports.at(-1)).toEqual({ kind: 'submit', id: 1, submission: { summary: 'Layout B', data: { layout: 'b' } } });

        page.send(htmlRenderSubmitReply(1));
        await settle();
        expect(page.sent).toContain(JSON.stringify({ type: 'test:sent', answer: { layout: 'b' } }));
    });

    test('puts Decline beside its last button, shows its progress in place, and hides it without moving the row once the page stops waiting', () => {
        const page = mountPage({ waiting: true, answer: null }, '<p>Pick one</p><div><button class="oc-button">A</button><button class="oc-button">B</button></div><p>Why</p>');
        const decline = page.win.document.querySelector('[data-oc-decline]');

        expect(decline?.textContent).toBe('Decline');
        expect(decline?.previousElementSibling?.textContent).toBe('B');
        expect(page.reports.some((report) => report?.kind === 'decline-placed' && report.placed)).toBe(true);

        decline?.dispatchEvent(new page.win.MouseEvent('click'));
        expect(page.reports.at(-1)).toEqual({ kind: 'decline' });
        expect(decline?.hasAttribute('disabled')).toBe(true);

        page.send(htmlRenderAnswerStateMessage({ waiting: false, answer: null, declining: true }));
        expect(decline?.getAttribute('aria-busy')).toBe('true');
        expect(decline?.textContent).toBe('Decline');

        page.send(htmlRenderAnswerStateMessage({ waiting: true, answer: null }));
        expect(decline?.hasAttribute('aria-busy')).toBe(false);
        expect(decline?.hasAttribute('disabled')).toBe(false);

        page.send(htmlRenderAnswerStateMessage({ waiting: false, answer: null }));
        expect(decline?.isConnected).toBe(true);
        expect(decline?.getAttribute('style')).toContain('hidden');
        expect(decline?.hasAttribute('disabled')).toBe(true);
    });

    test('shows the answer on its way in the button that sent it, and clears it when the host refuses', async () => {
        const page = mountPage({ waiting: true, answer: null }, '<button class="oc-button" id="a">A</button><button class="oc-button" id="b">B</button>');
        page.run('document.getElementById("a").addEventListener("click",function(){window.openchamber.submit({},"A").catch(function(){});});');
        const button = page.win.document.getElementById('a');
        button?.dispatchEvent(new page.win.MouseEvent('click', { bubbles: true }));
        expect(button?.getAttribute('aria-busy')).toBe('true');
        expect(button?.textContent).toBe('A');
        expect(page.win.document.getElementById('b')?.hasAttribute('aria-busy')).toBe(false);

        page.send(htmlRenderSubmitReply(1, 'offline'));
        await settle();
        expect(button?.hasAttribute('aria-busy')).toBe(false);
    });

    test('turns Decline off while its answer is on its way', () => {
        const page = mountPage({ waiting: true, answer: null }, '<button class="oc-button">Send</button>');
        page.run('window.openchamber.submit({},"Send");');
        expect(page.win.document.querySelector('[data-oc-decline]')?.hasAttribute('disabled')).toBe(true);
    });

    test('tells the host it found no button, so the host draws Decline under the page', () => {
        const page = mountPage({ waiting: true, answer: null });
        expect(page.win.document.querySelector('[data-oc-decline]')).toBeNull();
        expect(page.reports.some((report) => report?.kind === 'decline-placed' && !report.placed)).toBe(true);
    });
});

describe('a page whose own script throws', () => {
    const scriptErrors = (page: ReturnType<typeof mountPage>) => page.reports.filter((report) => report?.kind === 'script-error');
    const mount = (body: string) => {
        const clock = manualClock();
        return { page: mountPage({ waiting: true, answer: null }, body, clock), clock };
    };
    const throwInPage = (page: ReturnType<typeof mountPage>, message: string) => {
        page.win.dispatchEvent(new page.win.ErrorEvent('error', { message }));
    };
    const load = (page: ReturnType<typeof mountPage>, clock: ManualClock) => {
        page.win.dispatchEvent(new page.win.Event('load'));
        clock.advance(0);
    };
    // Past the short wait a page gets to draw a late control.
    const drawWait = 400;
    const failure = 'Uncaught InvalidCharacterError: The string to be decoded is not correctly encoded.';

    test('tells the host what it threw when it loads with nothing to answer with, and again when the host waits', () => {
        const { page, clock } = mount('<main id="app"></main>');
        throwInPage(page, failure);
        load(page, clock);
        clock.advance(drawWait - 1);
        expect(scriptErrors(page)).toEqual([]);
        clock.advance(1);
        expect(scriptErrors(page)).toEqual([{ kind: 'script-error', errors: [failure] }]);

        page.send(htmlRenderAnswerStateMessage({ waiting: false, answer: null }));
        page.send(htmlRenderAnswerStateMessage({ waiting: true, answer: null }));
        expect(scriptErrors(page)).toHaveLength(2);
    });

    for (const [control, body] of [
        ['a button', '<button class="oc-button">Send</button>'],
        ['an option tile', '<div class="oc-option">Red</div>'],
        ['a link', '<a href="https://example.com">Open</a>'],
    ]) {
        test(`says nothing when it still shows ${control} to answer with`, () => {
            const { page, clock } = mount(body);
            throwInPage(page, 'Uncaught ReferenceError: chart is not defined');
            load(page, clock);
            clock.advance(drawWait);

            expect(scriptErrors(page)).toEqual([]);
        });
    }

    test('says nothing when its script draws a button shortly after it loads', () => {
        const { page, clock } = mount('<main id="app"></main>');
        throwInPage(page, 'Uncaught ReferenceError: chart is not defined');
        load(page, clock);
        clock.advance(drawWait / 2);
        page.win.document.getElementById('app')?.append(page.win.document.createElement('button'));
        clock.advance(drawWait);

        expect(scriptErrors(page)).toEqual([]);
    });

    test('says nothing about a throw after it loaded, as in a click handler', () => {
        const { page, clock } = mount('<main id="app"></main>');
        load(page, clock);
        throwInPage(page, 'Uncaught Error: first click fails');
        clock.advance(drawWait);

        expect(scriptErrors(page)).toEqual([]);
    });
});

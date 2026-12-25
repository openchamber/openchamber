import React, { act } from 'react';
import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';

import type { ComposerEditorHandle } from '../../editor/ComposerEditor';

const ANDROID_UA = 'Mozilla/5.0 (Linux; Android 14) Chrome/130 Mobile';
const IPAD_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15';
const SCREEN_HEIGHT = 1180;
// The form's bottom edge in normal flow: the bottom of an iPad portrait screen.
const FORM_BOTTOM = SCREEN_HEIGHT;
const KEYBOARD_HEIGHT = 400;
const IDLE_CHECK_MS = 250;

interface Device {
    maxTouchPoints: number;
    standalone: boolean;
}

// The visual viewport as Safari reports it; tests move the keyboard by
// changing these numbers, with or without the event Safari may skip.
class FakeViewport extends EventTarget {
    offsetTop = 0;
    offsetLeft = 0;
    height = SCREEN_HEIGHT;
    width = 820;
}

// An iPad wider than 768px is a tablet surface, not mobile.
const TABLET_SURFACE = { isMobile: false, isDraftScreen: false, isFocused: false };

describe('useMobileViewportPin', () => {
    let dom: Window;
    let frames = new Map<number, (now: number) => void>();
    let nextFrame = 1;
    let checks = new Map<number, () => void>();
    let nextCheck = 1;
    let now = 0;
    let viewport = new FakeViewport();
    // What the ResizeObserver mock watches, so a test can report a resize.
    let observed: Array<{ target: Element; wake: () => void }> = [];

    /** Report a resize of `target` the way ResizeObserver does. */
    const resizeObserved = (target: Element) => {
        observed.filter((entry) => entry.target === target).forEach((entry) => entry.wake());
    };

    const setup = (device: Device, userAgent = IPAD_UA) => {
        dom = new Window({ url: 'http://localhost/' });
        Object.defineProperty(dom.navigator, 'userAgent', { value: userAgent });
        Object.defineProperty(dom.navigator, 'maxTouchPoints', { value: device.maxTouchPoints });
        Object.defineProperty(dom, 'matchMedia', {
            value: (query: string) => ({ matches: device.standalone && query === '(display-mode: standalone)' }),
        });
        Object.defineProperty(dom, 'visualViewport', { value: viewport });
        Object.defineProperty(dom.document.documentElement, 'clientHeight', { value: SCREEN_HEIGHT });
        Object.assign(dom, {
            setTimeout: (callback: () => void) => {
                checks.set(nextCheck, callback);
                return nextCheck++;
            },
            clearTimeout: (id: number) => checks.delete(id),
        });
        Object.assign(globalThis, {
            window: dom,
            document: dom.document,
            navigator: dom.navigator,
            requestAnimationFrame: (callback: (now: number) => void) => {
                frames.set(nextFrame, callback);
                return nextFrame++;
            },
            cancelAnimationFrame: (id: number) => frames.delete(id),
            ResizeObserver: class {
                private readonly callback: () => void;
                constructor(callback: () => void) {
                    this.callback = callback;
                }
                observe(target: Element) {
                    observed.push({ target, wake: this.callback });
                }
                disconnect() {
                    observed = observed.filter((entry) => entry.wake !== this.callback);
                }
            },
            IS_REACT_ACT_ENVIRONMENT: true,
        });
    };

    const flushFrames = () => {
        now += 16;
        const pending = [...frames.values()];
        frames.clear();
        pending.forEach((callback) => callback(now));
    };

    /** Run frames for `ms` of still time. */
    const holdStill = (ms: number) => {
        const end = now + ms;
        while (now < end && frames.size > 0) flushFrames();
    };

    /** Let the idle check's timer run. */
    const runCheck = () => {
        now += IDLE_CHECK_MS;
        const pending = [...checks.values()];
        checks.clear();
        pending.forEach((callback) => callback());
    };

    /**
     * The full composer's layout: a footer, and a region that holds the rows
     * above the text and the editor. Heights follow the limits the pin sets.
     */
    const mountFullComposer = async (surface: typeof TABLET_SURFACE) => {
        const { createRoot } = await import('react-dom/client');
        const { useMobileViewportPin } = await import('../useMobileViewportPin');
        const FOOTER = 100;
        const TEXT = 900;
        const layout = { rowsAbove: 60, boundTop: 56 };
        let editorBound: number | null = null;
        let reveals = 0;
        const scroller = document.createElement('div');
        const editorHeight = () => Math.min(TEXT, editorBound === null ? 384 : Math.max(24, editorBound));
        const contentHeight = () => layout.rowsAbove + editorHeight();
        Object.defineProperty(scroller, 'offsetHeight', { get: editorHeight });
        const editor: ComposerEditorHandle = {
            focus() {},
            blur() {},
            isFocused: () => true,
            getValue: () => '',
            getSettledValue: () => '',
            waitForPendingInput: async () => 'none',
            getSelection: () => ({ start: 0, end: 0 }),
            setSelection() {},
            selectAll() {},
            insertText() {},
            replaceRange() {},
            caretCoords: () => null,
            getScrollDOM: () => scroller,
            setHeightBound: (height) => { editorBound = height; },
            revealCaret: () => { reveals += 1; },
        };
        const editorRef = { current: editor };
        const formRef = React.createRef<HTMLFormElement>();
        const rowsRef = React.createRef<HTMLDivElement>();
        const rowsHeight = () => Math.min(contentHeight(), Number.parseFloat(rowsRef.current?.style.maxHeight || 'Infinity'));
        const Composer = ({
            focused,
            fullscreen = false,
            stripHeights = [],
        }: {
            focused: boolean;
            fullscreen?: boolean;
            stripHeights?: number[];
        }) => {
            useMobileViewportPin({ ...surface, isFocused: focused, isFullscreen: fullscreen, formRef, editorRef });
            let stripTop = layout.boundTop;
            const strips = stripHeights.map((height, index) => {
                const top = stripTop;
                stripTop += height;
                return { key: index, top, height };
            });
            return (
                <div data-composer-bound ref={(bound) => {
                    if (bound) bound.getBoundingClientRect = () => new dom.DOMRect(0, layout.boundTop, 390, SCREEN_HEIGHT - layout.boundTop);
                }}>
                    {strips.map((strip) => (
                        <div
                            key={strip.key}
                            data-chat-strip=""
                            ref={(node) => {
                                if (node) node.getBoundingClientRect = () => new dom.DOMRect(0, strip.top, 390, strip.height);
                            }}
                        />
                    ))}
                    <div data-composer-slot ref={(slot) => {
                        if (slot) slot.getBoundingClientRect = () => new dom.DOMRect(0, 0, 390, 0);
                    }}>
                        <form ref={formRef}><div data-composer-rows ref={rowsRef} /></form>
                    </div>
                </div>
            );
        };
        const container = document.createElement('div');
        document.body.append(container);
        const root = createRoot(container);
        await act(async () => root.render(<Composer focused={false} />));
        const form = formRef.current;
        const rows = rowsRef.current;
        if (!form || !rows) throw new Error('composer did not mount');
        Object.defineProperty(rows, 'offsetHeight', { get: rowsHeight });
        Object.defineProperty(rows, 'scrollHeight', { get: contentHeight });
        Object.defineProperty(form, 'offsetHeight', { get: () => FOOTER + rowsHeight() });
        return {
            form, rows, layout,
            editorBound: () => editorBound,
            reveals: () => reveals,
            bottom: () => Number.parseFloat(form.style.top) + form.offsetHeight,
            render: (props: { focused: boolean; fullscreen?: boolean; stripHeights?: number[] }) => act(() => root.render(<Composer {...props} />)),
            unmount: () => act(() => root.unmount()),
        };
    };

    const mountComposer = async (formHeight = 120, surface = TABLET_SURFACE) => {
        const { createRoot } = await import('react-dom/client');
        const { useMobileViewportPin } = await import('../useMobileViewportPin');

        const formRef = React.createRef<HTMLFormElement>();
        let slotLeft = 0;
        let slotWidth = 820;
        // Text wraps taller once the form is narrower than this width.
        let wrap: { below: number; height: number } | undefined;
        const heightOf = (form: HTMLFormElement) => {
            const width = Number.parseFloat(form.style.width);
            return wrap && width < wrap.below ? wrap.height : formHeight;
        };
        const Composer = ({ focused = surface.isFocused }: { focused?: boolean }) => {
            useMobileViewportPin({
                ...surface,
                isFocused: focused,
                isFullscreen: false,
                formRef,
                editorRef: React.createRef(),
            });
            return (
                <>
                {surface.isDraftScreen && <div className="oc-draft-center" ref={node => {
                    if (node) node.getBoundingClientRect = () => new dom.DOMRect(0, 56, 390, 400);
                }} />}
                <div data-composer-slot ref={(slot) => {
                    if (slot) slot.getBoundingClientRect = () => new dom.DOMRect(slotLeft, FORM_BOTTOM - formHeight, slotWidth, formHeight);
                }}>
                    <div style={{ display: 'contents' }}>
                        <form ref={(form) => {
                            formRef.current = form;
                            if (!form) return;
                            form.getBoundingClientRect = () => {
                                const offset = Number.parseFloat(form.style.top || '0');
                                const fixed = form.style.position === 'fixed';
                                return new dom.DOMRect(
                                    fixed ? Number.parseFloat(form.style.left) || 0 : slotLeft,
                                    fixed ? offset : FORM_BOTTOM - formHeight + offset,
                                    fixed ? Number.parseFloat(form.style.width) || 0 : slotWidth,
                                    heightOf(form),
                                );
                            };
                            Object.defineProperty(form, 'offsetHeight', { configurable: true, get: () => heightOf(form) });
                        }} style={{ position: 'relative' }}>
                            <textarea />
                        </form>
                    </div>
                </div>
                </>
            );
        };

        const container = document.createElement('div');
        document.body.append(container);
        const root = createRoot(container);
        await act(async () => root.render(<Composer />));

        const form = formRef.current;
        if (!form) throw new Error('composer form did not mount');
        const editor = form.querySelector('textarea');
        if (!editor) throw new Error('composer editor did not mount');
        return {
            form, editor,
            setSlot: (left: number, width: number) => { slotLeft = left; slotWidth = width; },
            /** Make the form `height` tall while its applied width is under `below`. */
            wrapBelowWidth: (below: number, height: number) => { wrap = { below, height }; },
            setFocused: (focused: boolean) => act(() => root.render(<Composer focused={focused} />)),
            unmount: () => act(() => root.unmount()),
        };
    };

    beforeEach(() => {
        frames = new Map();
        checks = new Map();
        now = 0;
        viewport = new FakeViewport();
        observed = [];
        spyOn(performance, 'now').mockImplementation(() => now);
    });

    afterEach(() => {
        mock.restore();
        dom.close();
    });

    test('lifts the composer above the software keyboard as soon as it has focus', async () => {
        setup({ maxTouchPoints: 5, standalone: true });
        const { form, editor, unmount } = await mountComposer();

        // The keyboard is already up, as when it is shown again after a
        // dismissal and no viewport event fires.
        viewport.height = SCREEN_HEIGHT - KEYBOARD_HEIGHT;
        editor.focus();
        flushFrames();
        expect(form.style.top).toBe(`-${KEYBOARD_HEIGHT}px`);

        // Stable once lifted: the next frame measures the same covered part.
        flushFrames();
        expect(form.style.top).toBe(`-${KEYBOARD_HEIGHT}px`);

        editor.blur();
        flushFrames();
        expect(form.style.top).toBe('');
        await unmount();
    });

    test('leaves the composer in place when no keyboard covers it', async () => {
        // A hardware keyboard: focus, but the visible area stays full height.
        setup({ maxTouchPoints: 5, standalone: true });
        const { form, editor, unmount } = await mountComposer();

        editor.focus();
        flushFrames();
        expect(form.style.top).toBe('');
        await unmount();
    });

    test('leaves an expanded composer in place when it cannot fit above the keyboard', async () => {
        setup({ maxTouchPoints: 5, standalone: true });
        // Focus mode: the form fills the chat area below the 50px header.
        const { form, editor, unmount } = await mountComposer(FORM_BOTTOM - 50);

        viewport.height = SCREEN_HEIGHT - KEYBOARD_HEIGHT;
        editor.focus();
        flushFrames();
        expect(form.style.top).toBe('');
        await unmount();
    });

    test('changes nothing in a Safari tab or on a Mac', async () => {
        for (const device of [
            { maxTouchPoints: 5, standalone: false },
            { maxTouchPoints: 0, standalone: true },
        ]) {
            setup(device);
            const { form, editor, unmount } = await mountComposer();

            viewport.height = SCREEN_HEIGHT - KEYBOARD_HEIGHT;
            editor.focus();
            flushFrames();
            expect(form.style.top).toBe('');
            await unmount();
            dom.close();
            viewport.height = SCREEN_HEIGHT;
        }
        // afterEach closes the last window again; give it a fresh one.
        setup({ maxTouchPoints: 0, standalone: false });
    });

    test('stops measuring every frame once the keyboard holds still, and still follows a silent move', async () => {
        setup({ maxTouchPoints: 5, standalone: true });
        const { form, editor, unmount } = await mountComposer();

        viewport.height = SCREEN_HEIGHT - KEYBOARD_HEIGHT;
        editor.focus();
        holdStill(2000);
        expect(form.style.top).toBe(`-${KEYBOARD_HEIGHT}px`);
        expect(frames.size).toBe(0);
        expect(checks.size).toBe(1);

        // A check that finds nothing moved goes back to waiting.
        runCheck();
        expect(frames.size).toBe(0);
        expect(checks.size).toBe(1);

        // A taller keyboard (emoji, predictions) arrives without an event.
        viewport.height = SCREEN_HEIGHT - KEYBOARD_HEIGHT - 50;
        runCheck();
        expect(form.style.top).toBe(`-${KEYBOARD_HEIGHT + 50}px`);
        // Back to frames while the keyboard may still be moving.
        expect(frames.size).toBe(1);

        await unmount();
        expect(frames.size).toBe(0);
        expect(checks.size).toBe(0);
    });

    test('a tap on the composer brings the frames back at once', async () => {
        setup({ maxTouchPoints: 5, standalone: true });
        const { form, editor, unmount } = await mountComposer();

        editor.focus();
        holdStill(2000);
        expect(frames.size).toBe(0);
        expect(checks.size).toBe(1);

        // The dismissed keyboard comes back on a tap, with no viewport event.
        viewport.height = SCREEN_HEIGHT - KEYBOARD_HEIGHT;
        editor.dispatchEvent(new window.PointerEvent('pointerdown', { bubbles: true }));
        expect(form.style.top).toBe(`-${KEYBOARD_HEIGHT}px`);
        expect(frames.size).toBe(1);
        expect(checks.size).toBe(0);
        await unmount();
    });

    test('clears the lift and schedules nothing once focus leaves the iPad composer', async () => {
        setup({ maxTouchPoints: 5, standalone: true });
        const { form, editor, unmount } = await mountComposer();

        viewport.height = SCREEN_HEIGHT - KEYBOARD_HEIGHT;
        editor.focus();
        holdStill(2000);
        expect(form.style.top).toBe(`-${KEYBOARD_HEIGHT}px`);

        editor.blur();
        runCheck();
        expect(form.style.top).toBe('');
        expect(frames.size).toBe(0);
        expect(checks.size).toBe(0);
        await unmount();
    });

    test('measures nothing on the iPad while the composer has no focus', async () => {
        setup({ maxTouchPoints: 5, standalone: true });
        const { unmount } = await mountComposer();

        viewport.dispatchEvent(new Event('resize'));
        expect(frames.size).toBe(0);
        expect(checks.size).toBe(0);
        await unmount();
    });

    test('settles the phone draft screen pin the same way', async () => {
        setup({ maxTouchPoints: 5, standalone: false });
        const { form, setFocused, unmount } = await mountComposer(120, {
            isMobile: true,
            isDraftScreen: true,
            isFocused: true,
        });

        viewport.height = SCREEN_HEIGHT - KEYBOARD_HEIGHT;
        holdStill(2000);
        expect(form.style.top).toBe(`${SCREEN_HEIGHT - KEYBOARD_HEIGHT - 120}px`);
        const welcome = form.closest('[data-composer-slot]')?.previousElementSibling;
        expect(welcome?.getAttribute('style')).toContain(`max-height: ${SCREEN_HEIGHT - KEYBOARD_HEIGHT - 120 - 56}px`);
        expect(frames.size).toBe(0);

        // Safari pans the visual viewport without telling anyone.
        viewport.offsetTop = 30;
        runCheck();
        expect(form.style.top).toBe(`${SCREEN_HEIGHT - KEYBOARD_HEIGHT - 120 + 30}px`);
        expect(frames.size).toBe(1);
        expect(welcome?.getAttribute('style')).toContain(`max-height: ${SCREEN_HEIGHT - KEYBOARD_HEIGHT - 120 - 56 + 30}px`);
        await setFocused(false);
        expect(welcome?.getAttribute('style') ?? '').not.toContain('max-height');
        await unmount();
    });

    test('keeps the focused Android composer aligned when the viewport changes', async () => {
        setup({ maxTouchPoints: 5, standalone: false }, 'Mozilla/5.0 (Linux; Android 14) Chrome/130 Mobile');
        viewport.width = 844;
        const { form, editor, setSlot, wrapBelowWidth, setFocused, unmount } = await mountComposer(120, {
            isMobile: true,
            isDraftScreen: false,
            isFocused: false,
        });
        setSlot(0, 844);
        editor.focus();
        await setFocused(true);
        expect(document.activeElement).toBe(editor);
        expect(form.style.left).toBe('0px');
        expect(form.style.width).toBe('844px');

        setSlot(12, 366);
        // The text wraps taller only once the hook applies the narrower width,
        // so the top is right only when it measures after setting that width.
        wrapBelowWidth(844, 160);
        expect(form.offsetHeight).toBe(120);
        viewport.width = 390;
        viewport.height = SCREEN_HEIGHT - KEYBOARD_HEIGHT;
        dom.dispatchEvent(new dom.Event('resize'));
        expect(document.activeElement).toBe(editor);
        expect(form.style.left).toBe('12px');
        expect(form.style.width).toBe('366px');
        expect(form.style.top).toBe(`${SCREEN_HEIGHT - KEYBOARD_HEIGHT - 160}px`);

        viewport.offsetLeft = 20;
        viewport.width = 340;
        viewport.dispatchEvent(new Event('resize'));
        expect(form.style.left).toBe('20px');
        expect(form.style.width).toBe('340px');

        viewport.height = SCREEN_HEIGHT;
        viewport.dispatchEvent(new Event('resize'));
        expect(form.style.top).toBe(`${SCREEN_HEIGHT - 160}px`);
        expect(form.style.left).toBe('20px');
        expect(form.style.width).toBe('340px');
        expect(document.activeElement).toBe(editor);

        editor.blur();
        await setFocused(false);
        expect(form.style.position).toBe('');
        expect(form.style.left).toBe('');
        expect(form.style.width).toBe('');
        expect(form.style.top).toBe('');
        await unmount();
    });

    test('fits the focused composer to a narrowed slot on the observer wake, with no viewport event', async () => {
        setup({ maxTouchPoints: 5, standalone: false }, 'Mozilla/5.0 (Linux; Android 14) Chrome/130 Mobile');
        viewport.width = 844;
        const { form, editor, setSlot, setFocused, unmount } = await mountComposer(120, {
            isMobile: true,
            isDraftScreen: false,
            isFocused: false,
        });
        setSlot(0, 844);
        editor.focus();
        await setFocused(true);
        holdStill(2000);
        expect(form.style.width).toBe('844px');
        // The tracker has settled: only the idle check is waiting.
        expect(frames.size).toBe(0);
        expect(checks.size).toBe(1);

        // A side panel opens and the chat column narrows; the window and the
        // visual viewport stay as they were, so only the slot reports it.
        setSlot(0, 520);
        const slot = form.closest('[data-composer-slot]');
        if (!slot) throw new Error('composer slot did not mount');
        resizeObserved(slot);
        expect(form.style.left).toBe('0px');
        expect(form.style.width).toBe('520px');
        expect(document.activeElement).toBe(editor);
        await unmount();
    });

    test('waits for usable Android viewport geometry and retains the last usable pin', async () => {
        setup({ maxTouchPoints: 5, standalone: false }, 'Mozilla/5.0 (Linux; Android 14) Chrome/130 Mobile');
        viewport.offsetLeft = 900;
        viewport.width = 100;
        const { form, editor, setFocused, unmount } = await mountComposer(120, {
            isMobile: true,
            isDraftScreen: false,
            isFocused: false,
        });
        editor.focus();
        await setFocused(true);
        expect(document.activeElement).toBe(editor);
        expect(form.style.position).not.toBe('fixed');
        expect(form.style.left).toBe('');
        expect(form.style.width).toBe('');

        viewport.offsetLeft = 20;
        viewport.width = 390;
        viewport.dispatchEvent(new Event('resize'));
        expect(form.style.position).toBe('fixed');
        expect(form.style.left).toBe('20px');
        expect(form.style.width).toBe('390px');

        viewport.width = 0;
        viewport.dispatchEvent(new Event('resize'));
        expect(form.style.left).toBe('20px');
        expect(form.style.width).toBe('390px');
        expect(document.activeElement).toBe(editor);

        viewport.offsetLeft = 30;
        viewport.width = 350;
        viewport.dispatchEvent(new Event('resize'));
        expect(form.style.left).toBe('30px');
        expect(form.style.width).toBe('350px');
        expect(document.activeElement).toBe(editor);
        await unmount();
    });

    test('fits a long Android prompt and its rows above the keyboard, panned or not', async () => {
        setup({ maxTouchPoints: 5, standalone: false }, ANDROID_UA);
        const composer = await mountFullComposer({ isMobile: true, isDraftScreen: false, isFocused: false });
        await composer.render({ focused: true });

        viewport.height = 355;
        viewport.dispatchEvent(new Event('resize'));
        // 355 visible less the 56 above the chat column.
        expect(composer.form.offsetHeight).toBeLessThanOrEqual(299);
        expect(composer.bottom()).toBe(355);
        expect(composer.editorBound()).toBe(299 - 100 - 60 - 4);

        // Panned past the column's top, the whole visual viewport is free.
        viewport.offsetTop = 489;
        viewport.dispatchEvent(new Event('scroll'));
        expect(composer.form.offsetHeight).toBeLessThanOrEqual(355);
        expect(composer.bottom()).toBe(844);
        expect(composer.editorBound()).toBe(355 - 100 - 60 - 4);
        await composer.unmount();
    });

    test('scrolls the rows and keeps the footer on the keyboard when they do not fit', async () => {
        setup({ maxTouchPoints: 5, standalone: false }, ANDROID_UA);
        const composer = await mountFullComposer({ isMobile: true, isDraftScreen: false, isFocused: false });
        await composer.render({ focused: true });

        viewport.offsetTop = 200;
        viewport.height = 170;
        viewport.dispatchEvent(new Event('resize'));
        expect(composer.form.offsetHeight).toBe(170);
        expect(composer.bottom()).toBe(370);
        expect(composer.rows.style.overflowY).toBe('auto');
        expect(composer.rows.scrollHeight).toBeGreaterThan(composer.rows.offsetHeight);

        // A row that arrives while the region is already full moves the caret.
        const before = composer.reveals();
        composer.layout.rowsAbove = 100;
        viewport.dispatchEvent(new Event('scroll'));
        expect(composer.reveals()).toBe(before + 1);
        expect(composer.bottom()).toBe(370);

        // Shorter than the footer: the top leaves the screen, never the footer.
        viewport.offsetTop = 0;
        viewport.height = 90;
        viewport.dispatchEvent(new Event('resize'));
        expect(composer.bottom()).toBe(90);

        const settled = composer.reveals();
        viewport.dispatchEvent(new Event('scroll'));
        expect(composer.reveals()).toBe(settled);
        await composer.unmount();
    });

    test('[issue-9536] keeps the pinned Android composer below lead and pinned chat strips and updates when strips change', async () => {
        setup({ maxTouchPoints: 5, standalone: false }, ANDROID_UA);
        const composer = await mountFullComposer({ isMobile: true, isDraftScreen: false, isFocused: false });
        await composer.render({ focused: true, stripHeights: [36] });

        viewport.height = 355;
        viewport.dispatchEvent(new Event('resize'));
        // 355 visible less header (56) and 36px lead strip = 263.
        expect(composer.form.offsetHeight).toBeLessThanOrEqual(263);
        expect(Number.parseFloat(composer.form.style.top)).toBeGreaterThanOrEqual(92);
        expect(composer.bottom()).toBe(355);
        expect(composer.editorBound()).toBe(263 - 100 - 60 - 4);

        // Adding a 36px pinned row below the lead strip lowers the top bound to 128 without needing a viewport event.
        await composer.render({ focused: true, stripHeights: [36, 36] });
        await act(async () => { await Promise.resolve(); });
        expect(composer.form.offsetHeight).toBeLessThanOrEqual(227);
        expect(Number.parseFloat(composer.form.style.top)).toBeGreaterThanOrEqual(128);
        expect(composer.bottom()).toBe(355);
        expect(composer.editorBound()).toBe(227 - 100 - 60 - 4);

        // Panned past both strips, the whole visual viewport is free.
        viewport.offsetTop = 489;
        viewport.dispatchEvent(new Event('scroll'));
        expect(composer.form.offsetHeight).toBeLessThanOrEqual(355);
        expect(composer.bottom()).toBe(844);
        expect(composer.editorBound()).toBe(355 - 100 - 60 - 4);

        // Back at the top and strips removed: reclaims the 72px immediately.
        viewport.offsetTop = 0;
        viewport.dispatchEvent(new Event('scroll'));
        await composer.render({ focused: true, stripHeights: [] });
        await act(async () => { await Promise.resolve(); });
        expect(composer.form.offsetHeight).toBeLessThanOrEqual(299);
        expect(composer.editorBound()).toBe(299 - 100 - 60 - 4);
        await composer.unmount();
    });

    test('gives the rows and the editor back when the Android pin ends', async () => {
        setup({ maxTouchPoints: 5, standalone: false }, ANDROID_UA);
        viewport.height = 355;
        const composer = await mountFullComposer({ isMobile: true, isDraftScreen: false, isFocused: false });
        expect(composer.editorBound()).toBeNull();
        for (const next of [{ focused: false }, { focused: true, fullscreen: true }]) {
            await composer.render({ focused: true });
            expect(composer.editorBound()).not.toBeNull();
            await composer.render(next);
            expect(composer.editorBound()).toBeNull();
            expect(composer.rows.style.maxHeight).toBe('');
            expect(composer.rows.style.overflowY).toBe('');
        }
        await composer.unmount();
    });

    test('leaves the iOS browser draft and the Capacitor composer their own height', async () => {
        viewport.height = 355;
        for (const capacitor of [false, true]) {
            setup({ maxTouchPoints: 5, standalone: false }, capacitor ? ANDROID_UA : IPAD_UA);
            if (capacitor) Object.assign(dom, { Capacitor: { isNativePlatform: () => true } });
            const composer = await mountFullComposer({ isMobile: true, isDraftScreen: true, isFocused: false });
            await composer.render({ focused: true });
            expect(composer.form.style.position).toBe(capacitor ? '' : 'fixed');
            expect(composer.editorBound()).toBeNull();
            expect(composer.rows.style.maxHeight).toBe('');
            await composer.unmount();
            if (!capacitor) dom.close();
        }
    });
});

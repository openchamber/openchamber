import React, { act } from 'react';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

const DOM_GLOBAL_NAMES = ['window', 'document', 'navigator', 'Node', 'Element', 'HTMLElement', 'Event', 'CustomEvent', 'ResizeObserver', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame', 'IS_REACT_ACT_ENVIRONMENT'] as const;

const SCREEN = { width: 412, height: 915 };
const HEADER_BOTTOM = 44;
const TITLE_ROW_BOTTOM = 102;
const DIGEST_BOTTOM = 130;
const BODY_BOTTOM = 678;

class ResizeObserverStub {
    static instances: ResizeObserverStub[] = [];
    private readonly callback: () => void;
    readonly observed: Element[] = [];

    constructor(callback: () => void) {
        this.callback = callback;
        ResizeObserverStub.instances.push(this);
    }

    observe(target: Element): void {
        this.observed.push(target);
    }
    unobserve(): void {}
    disconnect(): void {}

    notifyResize(target: Element): void {
        if (this.observed.includes(target)) this.callback();
    }

    static resize(target: Element): void {
        for (const observer of ResizeObserverStub.instances) {
            observer.notifyResize(target);
        }
    }
}

describe('useMobileAutocompleteMaxHeight', () => {
    let happyWindow: Window;
    let restoreGlobals: () => void;
    let root: { render: (node: React.ReactNode) => void; unmount: () => void } | undefined;

    beforeEach(() => {
        ResizeObserverStub.instances = [];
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
            ResizeObserver: ResizeObserverStub,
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
    });

    afterEach(async () => {
        if (root) await act(async () => root?.unmount());
        restoreGlobals();
        void happyWindow.happyDOM.close();
    });

    const mountPanel = async ({ chatViewportVisible = true, digestVisible = true, pinnedVisible = false, bodyBottom = BODY_BOTTOM, belowLeadDigest = true, activity = false }: { chatViewportVisible?: boolean; digestVisible?: boolean; pinnedVisible?: boolean; bodyBottom?: number; belowLeadDigest?: boolean; activity?: boolean } = {}) => {
        const { createRoot } = await import('react-dom/client');
        const { useMobileAutocompleteMaxHeight } = await import('./useMobileAutocompleteMaxHeight');

        const main = document.createElement('main');
        const column = document.createElement('div');
        column.setAttribute('data-composer-bound', '');
        const titleRow = document.createElement('div');
        const leadDigest = document.createElement('div');
        leadDigest.setAttribute('data-lead-digest', '');
        const hiddenViewport = document.createElement('div');
        hiddenViewport.setAttribute('data-scrollbar', 'chat');
        const chatViewport = document.createElement('div');
        chatViewport.setAttribute('data-scrollbar', 'chat');
        const composer = document.createElement('div');
        composer.setAttribute('data-composer-slot', 'floating');
        const pinnedRow = document.createElement('div');
        pinnedRow.setAttribute('data-pinned-row', '');
        column.append(titleRow, leadDigest, pinnedRow, hiddenViewport, chatViewport, composer);
        main.append(column);
        document.body.append(main);

        const panelRoot = document.createElement('div');
        composer.append(panelRoot);
        const rootApi = createRoot(panelRoot);
        root = rootApi;

        const bodyRef = React.createRef<HTMLDivElement>();
        const Panel = () => {
            const available = useMobileAutocompleteMaxHeight(bodyRef, true, 568, 0, activity ? 'activity' : belowLeadDigest ? 'btw' : 'default');
            return <div ref={bodyRef}>{available ?? 'none'}</div>;
        };
        await act(async () => rootApi.render(<Panel />));

        const body = bodyRef.current;
        if (!body) throw new Error('panel body did not mount');

        // happy-dom has no layout. Report the column rows above the composer as
        // the phone renders them: a 44px app header, a 58px title row, a 28px
        // lead digest row, and a panel body ending just above the composer.
        main.getBoundingClientRect = () => new happyWindow.DOMRect(0, HEADER_BOTTOM, SCREEN.width, SCREEN.height - HEADER_BOTTOM);
        titleRow.getBoundingClientRect = () => new happyWindow.DOMRect(0, HEADER_BOTTOM, SCREEN.width, TITLE_ROW_BOTTOM - HEADER_BOTTOM);
        // The digest is a row in the column's flex flow, so showing it takes
        // its height from the transcript below it.
        // The pinned row sits under the digest in the same flow, with the digest's height.
        const strips = { digest: digestVisible, pinned: pinnedVisible };
        const layOutStrips = () => {
            const stripHeight = DIGEST_BOTTOM - TITLE_ROW_BOTTOM;
            const digestHeight = strips.digest ? stripHeight : 0;
            const pinnedHeight = strips.pinned ? stripHeight : 0;
            leadDigest.getBoundingClientRect = () => new happyWindow.DOMRect(0, TITLE_ROW_BOTTOM, SCREEN.width, digestHeight);
            pinnedRow.getBoundingClientRect = () => new happyWindow.DOMRect(0, TITLE_ROW_BOTTOM + digestHeight, SCREEN.width, pinnedHeight);
            chatViewport.getBoundingClientRect = () => new happyWindow.DOMRect(
                0,
                TITLE_ROW_BOTTOM + digestHeight + pinnedHeight,
                SCREEN.width,
                chatViewportVisible ? SCREEN.height - TITLE_ROW_BOTTOM - digestHeight - pinnedHeight : 0,
            );
        };
        const setDigestVisible = (visible: boolean) => {
            strips.digest = visible;
            layOutStrips();
        };
        const setPinnedVisible = (visible: boolean) => {
            strips.pinned = visible;
            layOutStrips();
        };
        layOutStrips();
        hiddenViewport.getBoundingClientRect = () => new happyWindow.DOMRect(0, 0, 0, 0);
        const setBodyBottom = (bottom: number) => {
            body.getBoundingClientRect = () => new happyWindow.DOMRect(0, bottom - 46, SCREEN.width, 46);
        };
        setBodyBottom(bodyBottom);

        return { main, chatViewport, hiddenViewport, composer, body, setBodyBottom, showDigest: () => setDigestVisible(true), setPinnedVisible };
    };

    test('activity fits even when the keyboard leaves less than a normal panel minimum', async () => {
        const { body, setBodyBottom, composer } = await mountPanel({ activity: true });
        const space = () => body.style.getPropertyValue('--oc-activity-space');
        setBodyBottom(DIGEST_BOTTOM + 68);
        ResizeObserverStub.resize(composer);
        expect(space()).toBe('60px');
        Object.defineProperty(window, 'visualViewport', { configurable: true, value: Object.assign(new happyWindow.EventTarget(), { offsetTop: DIGEST_BOTTOM + 40 }) });
        window.dispatchEvent(new Event('oc:keyboard-settled'));
        expect(space()).toBe('20px');
        setBodyBottom(DIGEST_BOTTOM);
        ResizeObserverStub.resize(composer);
        expect(space()).toBe('0px');
        expect(body.hasAttribute('data-no-space')).toBe(true);
        setBodyBottom(BODY_BOTTOM);
        ResizeObserverStub.resize(composer);
        expect(body.hasAttribute('data-no-space')).toBe(false);
    });

    test('keeps the panel below the lead digest row', async () => {
        const { body } = await mountPanel();

        await act(async () => {
            window.dispatchEvent(new Event('resize'));
        });

        // Body bottom 678 - digest bottom 130 - 8px gap = 540, below the normal
        // 568 cap.
        expect(body.textContent).toBe('540');
    });

    test('falls back to the app header when no digest is on screen', async () => {
        const { body } = await mountPanel({ chatViewportVisible: false, digestVisible: false, bodyBottom: 500 });

        await act(async () => {
            window.dispatchEvent(new Event('resize'));
        });

        // Body bottom 500 - app header 44 - 8 = 448, below the normal 568 cap.
        expect(body.textContent).toBe('448');
    });

    test('re-measures when the lead digest row appears', async () => {
        const { body, chatViewport, showDigest } = await mountPanel({ digestVisible: false });

        await act(async () => {
            window.dispatchEvent(new Event('resize'));
        });
        expect(body.textContent).toBe('none');
        const observed = ResizeObserverStub.instances.flatMap((observer) => observer.observed);
        expect(observed).toContain(chatViewport);

        await act(async () => {
            showDigest();
            ResizeObserverStub.resize(chatViewport);
        });

        expect(body.textContent).toBe('540');
    });

    test('keeps the panel below the pinned row, with the lead digest above it and without', async () => {
        const stripHeight = DIGEST_BOTTOM - TITLE_ROW_BOTTOM;
        const alone = await mountPanel({ digestVisible: false, pinnedVisible: true });
        await act(async () => {
            window.dispatchEvent(new Event('resize'));
        });
        // The pinned row alone ends where the digest would: 678 - 130 - 8 = 540.
        expect(alone.body.textContent).toBe('540');
        await act(async () => root?.unmount());
        root = undefined;
        document.body.innerHTML = '';

        const both = await mountPanel({ digestVisible: true, pinnedVisible: true });
        await act(async () => {
            window.dispatchEvent(new Event('resize'));
        });
        // Two strips: the bound is the pinned row's bottom, one strip lower.
        expect(both.body.textContent).toBe(String(540 - stripHeight));
    });

    test('re-measures when the pinned row appears and when it leaves while the panel is open', async () => {
        const stripHeight = DIGEST_BOTTOM - TITLE_ROW_BOTTOM;
        const { body, chatViewport, setPinnedVisible } = await mountPanel();
        await act(async () => {
            window.dispatchEvent(new Event('resize'));
        });
        expect(body.textContent).toBe('540');

        // The row takes its height from the transcript, which is what the panel observes.
        await act(async () => {
            setPinnedVisible(true);
            ResizeObserverStub.resize(chatViewport);
        });
        expect(body.textContent).toBe(String(540 - stripHeight));

        await act(async () => {
            setPinnedVisible(false);
            ResizeObserverStub.resize(chatViewport);
        });
        expect(body.textContent).toBe('540');
    });

    test('re-measures when a growing draft lifts the floating composer', async () => {
        const { body, composer, setBodyBottom } = await mountPanel();

        await act(async () => {
            window.dispatchEvent(new Event('resize'));
        });
        expect(body.textContent).toBe('540');

        // A pasted multiline draft grows the floating composer by 200px. The
        // transcript and window keep their sizes; only the composer slot resizes.
        await act(async () => {
            setBodyBottom(BODY_BOTTOM - 200);
            ResizeObserverStub.resize(document.body);
        });
        expect(body.textContent).toBe('540');

        await act(async () => {
            ResizeObserverStub.resize(composer);
        });

        // Body bottom 478 - digest bottom 130 - 8 = 340.
        expect(body.textContent).toBe('340');
    });

    test('keeps the digest bound when the panel has no room left', async () => {
        const { body } = await mountPanel({ bodyBottom: DIGEST_BOTTOM - 2 });

        await act(async () => {
            window.dispatchEvent(new Event('resize'));
        });
        // Falling back to the app header here would hand back 76px above the
        // digest bottom and let the frame slide under the row.
        expect(body.textContent).toBe('0');
    });

    test('measures a body inside the activity card the same wherever the card is scrolled', async () => {
        const { body, composer, setBodyBottom } = await mountPanel({ belowLeadDigest: false });
        const card = document.createElement('div');
        card.className = 'oc-activity-card';
        const section = document.createElement('div');
        section.setAttribute('data-section', 'question');
        if (body.parentElement) section.append(body.parentElement);
        card.append(section);
        composer.append(card);
        const cardBottom = 400;
        const actionsHeight = 40;
        card.getBoundingClientRect = () => new happyWindow.DOMRect(0, 107, SCREEN.width, cardBottom - 107);
        for (const scrolledPast of [0, 60]) {
            const sectionBottom = cardBottom + 60 - scrolledPast;
            section.getBoundingClientRect = () => new happyWindow.DOMRect(0, sectionBottom - 353, SCREEN.width, 353);
            setBodyBottom(sectionBottom - actionsHeight);
            await act(async () => { window.dispatchEvent(new Event('resize')); });
            expect(body.textContent).toBe(String(cardBottom - actionsHeight - HEADER_BOTTOM - 8));
        }
    });

    test('leaves callers without the digest bound at the app header', async () => {
        const { body } = await mountPanel({ belowLeadDigest: false });

        await act(async () => {
            window.dispatchEvent(new Event('resize'));
        });
        // Body bottom 678 - app header 44 - 8 = 626, above the 568 cap.
        expect(body.textContent).toBe('none');
        expect(ResizeObserverStub.instances).toHaveLength(0);
    });

    const mountCappedBtwPanel = async (initialAnchorBottom: number) => {
        const HEADER_HEIGHT = 40;
        const SPACER_HEIGHT = 8;
        const NATURAL_FRAME_HEIGHT = 300;
        let anchorBottom = initialAnchorBottom;
        const { createRoot } = await import('react-dom/client');
        const { useMobileAutocompleteMaxHeight } = await import('./useMobileAutocompleteMaxHeight');

        const main = document.createElement('main');
        const column = document.createElement('div');
        column.setAttribute('data-composer-bound', '');
        // The composer also has this class, but its bottom is not the anchor.
        column.className = 'chat-input-column';
        const panelAnchor = document.createElement('div');
        panelAnchor.className = 'chat-input-column';
        panelAnchor.setAttribute('data-floating-panel-root', 'true');
        column.append(panelAnchor);
        main.append(column);
        document.body.append(main);

        main.getBoundingClientRect = () => new happyWindow.DOMRect(0, HEADER_BOTTOM, SCREEN.width, SCREEN.height - HEADER_BOTTOM);
        column.getBoundingClientRect = () => new happyWindow.DOMRect(0, 0, SCREEN.width, 900);
        panelAnchor.getBoundingClientRect = () => new happyWindow.DOMRect(0, anchorBottom, SCREEN.width, 0);

        const rootApi = createRoot(panelAnchor);
        root = rootApi;

        const bodyRef = React.createRef<HTMLDivElement>();
        const measureBody = (body: HTMLDivElement | null) => {
            bodyRef.current = body;
            if (!body) return;
            const frame = body.parentElement;
            if (!frame) throw new Error('panel frame did not mount');
            body.getBoundingClientRect = () => {
                // Happy DOM does not lay out flex rows. The header and spacer
                // keep their height; the transcript gets the space left over.
                const cap = frame.style.maxHeight ? Number.parseFloat(frame.style.maxHeight) : NATURAL_FRAME_HEIGHT;
                const top = anchorBottom - cap + HEADER_HEIGHT;
                const height = Math.max(0, cap - HEADER_HEIGHT - SPACER_HEIGHT);
                return new happyWindow.DOMRect(0, top, SCREEN.width, height);
            };
        };
        const Panel = () => {
            const available = useMobileAutocompleteMaxHeight(bodyRef, true, 568, 0, 'btw');
            return (
                <div style={{ maxHeight: available }}>
                    <div ref={measureBody}>{available ?? 'none'}</div>
                </div>
            );
        };
        await act(async () => rootApi.render(<Panel />));

        const body = bodyRef.current;
        if (!body) throw new Error('panel body did not mount');
        const moveAnchor = (bottom: number) => act(async () => {
            anchorBottom = bottom;
            window.dispatchEvent(new Event('resize'));
        });
        return { body, moveAnchor };
    };

    test('collapses the transcript to zero and restores it as space returns', async () => {
        const { body, moveAnchor } = await mountCappedBtwPanel(238);
        expect(body.textContent).toBe('178');

        // At a zero cap, the clipped body's bottom would report room again
        // and measuring it directly would alternate between 0 and 46px.
        await moveAnchor(58);
        expect(body.textContent).toBe('0');

        await moveAnchor(238);
        expect(body.textContent).toBe('178');
    });

    test('settles when the body crosses the zero-height boundary', async () => {
        // A cap of 56 leaves an 8px body whose bottom yields 48. With a
        // cap of 48 the body has no room, and the root alone would yield 56.
        const { body } = await mountCappedBtwPanel(108);
        expect(body.textContent).toBe('48');
    });
});

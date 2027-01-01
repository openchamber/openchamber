import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

import { createCardRoomHold, type CardRoomHold } from './cardRoomHold';
import { dispatchCardRoomChange } from './timelineScrollIntent';

const VIEW = 600;
const SPACER = 144;
const ROOM = 170;
const SLACK = 10;

describe('the room the activity card takes back from under a reader', () => {
    let win: Window;
    let restoreGlobals: () => void;
    let observers: Array<{ connected: boolean; run: () => void }>;
    let frames: Array<() => void>;
    let timers: Array<() => void>;
    let node: HTMLElement;
    let content: HTMLElement;
    let spacer: HTMLElement;
    let rows: number;
    let room: number;
    let scroll: number;
    let view: number;
    let reads: boolean;
    let nearEnd: boolean;
    let clamps: boolean;
    let calls: string[];
    let gapsOffered: number;
    let hold: CardRoomHold;

    const gap = () => Number.parseFloat(content.style.paddingBottom) || 0;
    const naturalEnd = () => Math.max(0, rows + SPACER + room - view);
    const settle = () => { for (const observer of observers) if (observer.connected) observer.run(); };
    const nextFrame = () => { for (const run of frames.splice(0)) run(); };
    const scrollBy = (px: number) => {
        scroll = Math.max(0, Math.min(naturalEnd() + gap(), scroll + px));
        node.dispatchEvent(new Event('scroll'));
    };
    const standAbove = (px: number) => { scroll = naturalEnd() - px; };
    const setRoom = (next: number) => {
        dispatchCardRoomChange(spacer, { from: room, to: next });
        room = next;
        settle();
    };

    beforeEach(() => {
        win = new Window();
        observers = [];
        frames = [];
        timers = [];
        class ResizeObserverStub {
            private readonly entry: { connected: boolean; run: () => void };
            constructor(run: () => void) {
                this.entry = { connected: false, run };
                observers.push(this.entry);
            }
            observe() { this.entry.connected = true; }
            disconnect() { this.entry.connected = false; }
        }
        Object.defineProperty(win, 'requestAnimationFrame', { configurable: true, value: (run: () => void) => frames.push(run) });
        Object.defineProperty(win, 'cancelAnimationFrame', { configurable: true, value: () => { frames = []; } });
        const values = {
            window: win, document: win.document, HTMLElement: win.HTMLElement, Element: win.Element, Event: win.Event,
            CustomEvent: win.CustomEvent, KeyboardEvent: win.KeyboardEvent, getComputedStyle: win.getComputedStyle.bind(win), ResizeObserver: ResizeObserverStub,
            setTimeout: (run: () => void) => timers.push(run), clearTimeout: () => { timers = []; },
        };
        const previous = Object.keys(values).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
        for (const [name, value] of Object.entries(values)) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
        restoreGlobals = () => {
            for (const [name, descriptor] of previous) {
                if (descriptor) Object.defineProperty(globalThis, name, descriptor);
                else Reflect.deleteProperty(globalThis, name);
            }
        };
        node = document.createElement('div');
        content = document.createElement('div');
        spacer = document.createElement('div');
        Object.defineProperty(node, 'scrollTop', { configurable: true, get: () => scroll, set: (top: number) => { scroll = top; } });
        content.append(spacer);
        node.append(content);
        document.body.append(node);
        rows = 2000;
        room = ROOM;
        view = VIEW;
        reads = true;
        nearEnd = false;
        clamps = false;
        calls = [];
        gapsOffered = 0;
        hold = createCardRoomHold({
            node,
            getState: () => {
                if (clamps) scroll = Math.min(scroll, naturalEnd() + gap());
                return { scroll, scrollLength: view, contentLength: Math.max(view, rows + SPACER + room + gap()) };
            },
            isReader: () => reads,
            isNearEnd: () => nearEnd,
            onLeftEnd: () => { calls.push('left'); nearEnd = false; },
            onReachedEnd: () => calls.push('reached'),
            onGap: () => { gapsOffered += 1; nearEnd = false; },
            goToEnd: () => calls.push('end'),
            keepPlace: () => calls.push('keep'),
        });
    });

    afterEach(() => {
        hold.dispose();
        restoreGlobals();
        void win.happyDOM.close();
    });

    test('a reader inside the room gets exactly what his place still needs', () => {
        standAbove(100);
        setRoom(0);

        expect(gap()).toBe(ROOM - 100 + SLACK);
        expect(scroll).toBeLessThanOrEqual(naturalEnd() + gap());
    });

    test('a reader further up, one who follows and one at the very end get nothing', () => {
        standAbove(ROOM);
        setRoom(0);
        expect(gap()).toBe(0);

        setRoom(ROOM);
        reads = false;
        standAbove(100);
        setRoom(0);
        expect(gap()).toBe(0);

        hold.drop();
        reads = true;
        room = ROOM;
        settle();
        scrollBy(5000);
        setRoom(0);
        expect(gap()).toBe(0);
    });

    test('a card that folds in steps keeps him in place past the point where he stands at the end', () => {
        standAbove(20);
        for (const next of [160, 150, 120, 60, 0]) setRoom(next);

        expect(gap()).toBe(ROOM - 20 + SLACK);
    });

    test('more than 40px of empty space offers the end, once per gap, however little he had scrolled up', () => {
        nearEnd = true;
        standAbove(15);
        setRoom(ROOM - 55);
        expect([gap(), gapsOffered]).toEqual([40 + SLACK, 0]);

        scrollBy(1);
        expect(gapsOffered).toBe(1);
        scrollBy(-1);
        setRoom(0);
        rows += 20;
        settle();
        expect(gapsOffered).toBe(1);

        hold.drop();
        setRoom(ROOM);
        standAbove(15);
        setRoom(0);
        expect(gapsOffered).toBe(2);
    });

    test('a line that gets 8px shorter just before the card folds clamps nobody in the gap', () => {
        standAbove(20);
        setRoom(0);
        const place = scroll;
        setRoom(ROOM);
        setRoom(100);
        rows -= 8;
        clamps = true;
        setRoom(60);
        expect(scroll).toBe(place);

        rows -= 8;
        setRoom(0);
        expect(scroll).toBe(place);
    });

    test('the place of someone at the very end is kept before the room changes, and after everything is still', () => {
        nearEnd = true;
        room = 0;
        standAbove(0);
        setRoom(ROOM);
        expect(calls).toEqual(['keep']);

        hold.drop();
        scrollBy(ROOM);
        setRoom(0);
        expect(calls).toEqual(['keep', 'keep']);
        for (const run of timers.splice(0)) run();
        expect([calls, gap()]).toEqual([['keep', 'keep', 'keep'], 0]);
    });

    test('opening the card again gives back the earlier view', () => {
        standAbove(100);
        const place = scroll;
        setRoom(0);
        setRoom(ROOM);

        expect([gap(), scroll, naturalEnd() - scroll]).toEqual([0, place, 100]);
    });

    test('content below fills the gap, and content above leaves it once the list has made up for it', () => {
        standAbove(100);
        setRoom(0);
        rows += 30;
        settle();
        expect(gap()).toBe(ROOM - 130 + SLACK);

        rows += 500;
        node.dispatchEvent(new Event('scroll'));
        expect(gap()).toBe(ROOM - 130 + SLACK);
        scroll += 500;
        settle();
        expect(gap()).toBe(ROOM - 130 + SLACK);
    });

    test('in a chat shorter than the view the gap makes up for what the chat lacks, until he is at the top', () => {
        rows = 400;
        clamps = true;
        standAbove(40);
        const place = scroll;
        setRoom(0);
        expect([scroll, gap()]).toEqual([place, place + VIEW - 400 - SPACER + SLACK]);

        scrollBy(-place);
        expect([scroll, gap()]).toEqual([0, 0]);
    });

    test('a chat that fits the view once the card is closed has nothing left to scroll, so he is at its end', () => {
        rows = 400;
        scroll = 0;
        setRoom(0);

        expect([calls, gap()]).toEqual([['keep', 'reached'], 0]);
    });

    test('a chat with nothing left to scroll once the gap is gone has him at its end, too', () => {
        rows = 400;
        standAbove(40);
        setRoom(0);
        expect(calls).toEqual([]);

        scrollBy(-1000);
        expect([scroll, gap(), calls]).toEqual([0, 0, ['keep', 'reached']]);
    });

    test('a keyboard that goes and clamps him to the real end brings him there, a card that closes does not', () => {
        nearEnd = true;
        clamps = true;
        room = 0;
        standAbove(30);
        setRoom(ROOM);
        setRoom(ROOM - 10);
        expect([calls, gap()]).toEqual([[], 0]);

        rows -= 330;
        settle();
        expect(calls).toEqual(['keep', 'reached']);
    });

    test('content that ends at the real end, grown or folded, has him there once all is still', () => {
        standAbove(100);
        setRoom(0);
        rows += ROOM - 100;
        settle();
        expect([naturalEnd() - scroll, calls]).toEqual([0, []]);
        for (const run of timers.splice(0)) run();
        expect([calls, hold.decidesEnd()]).toEqual([['keep', 'reached'], false]);

        rows += 60;
        settle();
        setRoom(40);
        calls = [];
        rows -= 60;
        setRoom(0);
        expect([naturalEnd() - scroll, calls]).toEqual([0, []]);
        for (const run of timers.splice(0)) run();
        expect(calls).toEqual(['keep', 'reached']);
    });

    test('someone a shorter line brought to the end keeps his place, someone who went there does not', () => {
        for (const [up, frames] of [[9, 1], [9, 2], [5, 2]] as const) {
            nearEnd = true;
            hold.drop();
            clamps = false;
            setRoom(ROOM);
            scrollBy(5000);
            scrollBy(-up);
            clamps = true;
            rows -= 8;
            if (frames === 2) {
                scrollBy(0);
                settle();
                scrollBy(0);
            }
            setRoom(0);
            expect(gap()).toBe(ROOM - Math.max(0, up - 8) + SLACK);
        }

        for (const follows of [false, true]) {
            nearEnd = true;
            hold.drop();
            setRoom(ROOM);
            scrollBy(5000);
            if (follows) {
                reads = false;
                rows += 30;
                settle();
            }
            rows -= 30;
            settle();
            reads = true;
            setRoom(0);
            expect(gap()).toBe(0);
        }

        nearEnd = true;
        hold.drop();
        standAbove(30);
        setRoom(ROOM);
        rows -= 300;
        settle();
        expect(calls.at(-1)).toBe('reached');
        setRoom(0);
        expect(gap()).toBe(0);
    });

    test('a correction by the list that ends at the real end does not count as his scroll there', () => {
        nearEnd = true;
        standAbove(0);
        setRoom(ROOM + 50);
        setRoom(ROOM);
        rows += 90;
        scroll += 90;
        settle();
        node.dispatchEvent(new Event('scroll'));
        nextFrame();

        expect(calls).toEqual(['keep']);
    });

    test('the gap never grows when content below goes away', () => {
        standAbove(100);
        setRoom(0);
        const before = gap();
        rows -= 300;
        settle();

        expect(gap()).toBe(before);
    });

    test('scrolling up takes the gap away, and only scrolling down to the real end counts as reaching it', () => {
        standAbove(100);
        setRoom(0);
        expect(hold.decidesEnd()).toBe(true);

        scrollBy(-40);
        expect(gap()).toBe(ROOM - 140 + SLACK);
        scrollBy(-50);
        expect([gap(), calls, hold.decidesEnd()]).toEqual([0, [], true]);

        scrollBy(500);
        expect([calls, hold.decidesEnd()]).toEqual([['keep', 'reached'], false]);
    });

    test('far from the end with no gap the list keeps his place and decides again', () => {
        standAbove(600);
        setRoom(0);
        rows += 20;
        settle();
        expect([timers.length, calls, hold.decidesEnd()]).toEqual([0, ['keep'], false]);
    });

    test('a card that opens does not push someone near the end away from it, but his own scroll does', () => {
        nearEnd = true;
        room = 0;
        standAbove(30);
        setRoom(ROOM);
        expect(hold.decidesEnd()).toBe(true);

        scrollBy(-30);
        rows += 300;
        scroll += 300;
        settle();
        expect(calls).toEqual([]);
        scrollBy(-30);
        expect([calls, hold.decidesEnd()]).toEqual([['keep', 'left'], false]);
    });

    test('a card that changes its height keeps the sum of what he scrolled up since it opened', () => {
        for (const openedFor of ['reader', 'follower'] as const) {
            calls = [];
            nearEnd = true;
            hold.drop();
            room = 0;
            settle();
            scrollBy(5000);
            reads = openedFor === 'reader';
            setRoom(ROOM);
            if (openedFor === 'follower') scrollBy(5000);
            reads = true;
            scrollBy(-30);
            setRoom(ROOM + 40);
            expect(calls).not.toContain('left');
            scrollBy(-20);
            expect(calls).toContain('left');
        }
    });

    test('a small gap that a reply fills exactly has him at the real end, also near it', () => {
        nearEnd = true;
        standAbove(20);
        setRoom(ROOM - 40);
        expect([gap(), gapsOffered]).toEqual([20 + SLACK, 0]);
        rows += 20;
        settle();
        expect(calls).toEqual([]);
        for (const run of timers.splice(0)) run();
        expect(calls).toEqual(['keep', 'reached']);
    });

    test('someone near the end leaves it when content came in under the card that closes', () => {
        nearEnd = true;
        room = 0;
        standAbove(30);
        setRoom(ROOM);
        rows += 200;
        settle();
        expect(calls).toEqual([]);

        setRoom(100);
        rows += 33;
        settle();
        expect(calls).toEqual([]);

        setRoom(0);
        expect(calls).toEqual(['keep', 'left']);
    });

    test('End leads out of the gap unless something else used the key', () => {
        const press = (target: HTMLElement, init: KeyboardEventInit = {}) => {
            const event = new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true, ...init });
            target.dispatchEvent(event);
            return event;
        };
        press(spacer);
        nextFrame();
        expect(calls).toEqual([]);

        standAbove(100);
        setRoom(0);
        press(spacer).preventDefault();
        nextFrame();
        expect(calls).toEqual([]);

        press(spacer);
        nextFrame();
        expect(calls).toEqual(['end']);

        press(spacer);
        hold.dispose();
        nextFrame();
        expect(calls).toEqual(['end']);
    });

    test('a hidden chat keeps what it had, and leaving it takes everything back', () => {
        standAbove(100);
        setRoom(0);
        const before = gap();
        view = 0;
        scroll = 0;
        settle();
        expect(gap()).toBe(before);

        hold.dispose();
        expect(content.style.paddingBottom).toBe('');
        dispatchCardRoomChange(spacer, { from: 50, to: 0 });
        expect(content.style.paddingBottom).toBe('');
    });
});

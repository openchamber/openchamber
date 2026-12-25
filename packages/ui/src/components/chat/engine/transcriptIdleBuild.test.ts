import { expect, test } from 'bun:test';

import { holdLayoutTransition } from '@/lib/layoutAnimation';
import { IdleBuilds } from './transcriptIdleBuild';

type Row = { index: number; built: boolean; sticky: boolean; carrier: { offsetHeight: number } };

/** Ends the opening phase: its one queued row builds in idle time. */
const finishOpening = (builds: IdleBuilds<Row>, idle: () => void) => {
    builds.take([{ index: 0, built: false, sticky: false, carrier: { offsetHeight: 100 } }]);
    idle();
};

const stand = ({ opened = true } = {}) => {
    const rows: Row[] = Array.from({ length: 40 }, (_, index) => ({ index, built: false, sticky: false, carrier: { offsetHeight: 100 } }));
    const order: number[] = [];
    let pending: ((budget: number) => void) | null = null;
    let passPending = false;
    const taken = new Set<Row>();
    const builds = new IdleBuilds<Row>({
        connected: () => true,
        owns: () => true,
        build: (row) => { row.built = true; order.push(row.index); },
        commit: () => {},
        // Rows 100 px tall; the viewport shows rows 20 to 25.
        indexAt: (offset) => Math.max(0, Math.min(39, Math.floor(offset / 100))),
        scroller: () => ({ scrollTop: 2000, clientHeight: 600 }),
        shift: () => 0,
        passPending: () => passPending,
        shellsIn: (first, last) => rows.slice(first, last + 1).filter((row) => !row.built && taken.has(row)),
        idle: (run) => { pending = run; return () => { pending = null; }; },
    });
    const idle = (budget: number) => { const run = pending; pending = null; run?.(budget); };
    if (opened) {
        finishOpening(builds, () => idle(1000));
        order.length = 0;
    }
    const take = (list: Row[]) => { for (const row of list) taken.add(row); builds.take(list); };
    return { rows, order, builds: { take, stop: () => builds.stop() }, idle, waiting: () => pending !== null, setPassPending: (value: boolean) => { passPending = value; } };
};

test('rows about to come on screen and sticky heads build at once, the rest in idle time nearest first', () => {
    const { rows, order, builds, idle, setPassPending, waiting } = stand();
    rows[2].sticky = true;
    builds.take([rows[5], rows[2], rows[18], rows[22], rows[31], rows[35], rows[33]]);
    // A viewport around the screen (rows 14 to 32) and the sticky head build in the frame.
    expect(order).toEqual([2, 18, 22, 31]);
    // A newer window pass is waiting: the slice builds nothing and parks the
    // queue until that pass takes it again.
    setPassPending(true);
    idle(1000);
    expect(order).toEqual([2, 18, 22, 31]);
    expect(waiting()).toBe(false);
    setPassPending(false);
    builds.take([rows[5], rows[33], rows[35]]);
    idle(1000);
    expect(order).toEqual([2, 18, 22, 31, 33, 35, 5]);
});

test('a transcript that is opening builds only what the screen shows at once and the rest in idle time', () => {
    const { rows, order, builds, idle } = stand({ opened: false });
    builds.take([rows[18], rows[22], rows[26], rows[31]]);
    // Rows 20 to 25 are on screen; a quarter viewport around them reaches 18 to 27.
    expect(order).toEqual([18, 22, 26]);
    idle(1000);
    expect(order).toEqual([18, 22, 26, 31]);
    builds.take([rows[14], rows[32]]);
    expect(order).toEqual([18, 22, 26, 31, 14, 32]);
});

test('an idle slice stops at its budget after one row and the rest waits for the next', () => {
    const { rows, order, builds, idle, waiting } = stand();
    builds.take([rows[5], rows[35], rows[2]]);
    idle(-1);
    expect(order).toEqual([35]);
    expect(waiting()).toBe(true);
    builds.stop();
    expect(waiting()).toBe(false);
});

test('rows a build brings on screen build in the same take', () => {
    const rows: Row[] = Array.from({ length: 40 }, (_, index) => ({ index, built: false, sticky: false, carrier: { offsetHeight: 100 } }));
    const order: number[] = [];
    // Row 31 was estimated 600 px taller than it builds: once built, rows
    // below it move up by six rows.
    let pull = 0;
    let drain = () => {};
    const builds = new IdleBuilds<Row>({
        connected: () => true,
        owns: () => true,
        build: (row) => { row.built = true; if (row.index > 0) order.push(row.index); if (row.index === 31) pull = 600; },
        commit: () => {},
        indexAt: (offset) => Math.max(0, Math.min(39, Math.floor((offset + pull) / 100))),
        scroller: () => ({ scrollTop: 2000, clientHeight: 600 }),
        shift: () => 0,
        passPending: () => false,
        shellsIn: (first, last) => rows.slice(first, last + 1).filter((row) => !row.built),
        idle: (run) => { drain = () => run(1000); return () => {}; },
    });
    for (const row of rows.slice(14, 33)) if (row.index !== 31) row.built = true;
    rows[31].built = true;
    finishOpening(builds, () => drain());
    rows[31].built = false;
    // Only row 31 was in the window the pass computed; the rows it pulls on
    // screen were never queued and still build in the same take.
    builds.take([rows[31]]);
    expect(order).toEqual([31, 33, 34, 35, 36, 37, 38]);
});

test('the urgent check keeps building until no shell is left in the visible range', () => {
    const rows: Row[] = Array.from({ length: 60 }, (_, index) => ({ index, built: false, sticky: false, carrier: { offsetHeight: 100 } }));
    // Rows 31, 37, 43 and 49 were each estimated 600 px taller than they
    // build: every round of urgent builds uncovers the next one.
    const oversized = new Set([31, 37, 43, 49]);
    let pull = 0;
    let drain = () => {};
    const builds = new IdleBuilds<Row>({
        connected: () => true,
        owns: () => true,
        build: (row) => { row.built = true; if (oversized.has(row.index)) pull += 600; },
        commit: () => {},
        indexAt: (offset) => Math.max(0, Math.min(59, Math.floor((offset + pull) / 100))),
        scroller: () => ({ scrollTop: 2000, clientHeight: 600 }),
        shift: () => 0,
        passPending: () => false,
        shellsIn: (first, last) => rows.slice(first, last + 1).filter((row) => !row.built),
        idle: (run) => { drain = () => run(1000); return () => {}; },
    });
    for (const row of rows.slice(14, 33)) if (row.index !== 31) row.built = true;
    rows[31].built = true;
    finishOpening(builds, () => drain());
    rows[31].built = false;
    builds.take([rows[31]]);
    // Row 56 comes into range only in the fifth round.
    expect(rows[56].built).toBe(true);
    expect(rows[57].built).toBe(false);
});

test('rows off screen wait for a moving panel, rows on screen do not', () => {
    const had = Object.getOwnPropertyDescriptor(globalThis, 'document');
    const frames: (() => void)[] = [];
    const frame = globalThis.requestAnimationFrame;
    Object.defineProperty(globalThis, 'document', { configurable: true, value: { documentElement: { setAttribute: () => {}, removeAttribute: () => {} } } });
    globalThis.requestAnimationFrame = (run) => frames.push(() => run(0));
    try {
        const { rows, order, builds, idle, waiting } = stand();
        const release = holdLayoutTransition();
        builds.take([rows[22], rows[35]]);
        expect(order).toEqual([22]);
        expect(waiting()).toBe(false);
        release();
        for (const run of frames.splice(0)) run();
        expect(waiting()).toBe(true);
        idle(1000);
        expect(order).toEqual([22, 35]);
        const again = holdLayoutTransition();
        builds.take([rows[36]]);
        builds.stop();
        again();
        for (const run of frames.splice(0)) run();
        expect(waiting()).toBe(false);
        expect(order).toEqual([22, 35]);
    } finally {
        globalThis.requestAnimationFrame = frame;
        if (had) Object.defineProperty(globalThis, 'document', had);
        else Reflect.deleteProperty(globalThis, 'document');
    }
});

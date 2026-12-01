import { expect, test } from 'bun:test';

import { IdleBuilds } from './transcriptIdleBuild';

type Row = { index: number; built: boolean; sticky: boolean; carrier: HTMLElement };

const stand = () => {
    const rows: Row[] = Array.from({ length: 40 }, (_, index) => ({ index, built: false, sticky: false, carrier: { offsetHeight: 100 } as HTMLElement }));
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
        scroller: () => ({ scrollTop: 2000, clientHeight: 600 }) as HTMLElement,
        shift: () => 0,
        passPending: () => passPending,
        shellsIn: (first, last) => rows.slice(first, last + 1).filter((row) => !row.built && taken.has(row)),
        idle: (run) => { pending = run; return () => { pending = null; }; },
    });
    const idle = (budget: number) => { const run = pending; pending = null; run?.(budget); };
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
    const rows: Row[] = Array.from({ length: 40 }, (_, index) => ({ index, built: false, sticky: false, carrier: { offsetHeight: 100 } as HTMLElement }));
    const order: number[] = [];
    // Row 31 was estimated 600 px taller than it builds: once built, rows
    // below it move up by six rows.
    let pull = 0;
    const builds = new IdleBuilds<Row>({
        connected: () => true,
        owns: () => true,
        build: (row) => { row.built = true; order.push(row.index); if (row.index === 31) pull = 600; },
        commit: () => {},
        indexAt: (offset) => Math.max(0, Math.min(39, Math.floor((offset + pull) / 100))),
        scroller: () => ({ scrollTop: 2000, clientHeight: 600 }) as HTMLElement,
        shift: () => 0,
        passPending: () => false,
        shellsIn: (first, last) => rows.slice(first, last + 1).filter((row) => !row.built),
        idle: () => () => {},
    });
    // Only row 31 was in the window the pass computed; the rows it pulls on
    // screen were never queued and still build in the same take.
    for (const row of rows.slice(14, 33)) if (row.index !== 31) row.built = true;
    builds.take([rows[31]]);
    expect(order).toEqual([31, 33, 34, 35, 36, 37, 38]);
});

test('the urgent check keeps building until no shell is left in the visible range', () => {
    const rows: Row[] = Array.from({ length: 60 }, (_, index) => ({ index, built: false, sticky: false, carrier: { offsetHeight: 100 } as HTMLElement }));
    // Rows 31, 37, 43 and 49 were each estimated 600 px taller than they
    // build: every round of urgent builds uncovers the next one.
    const oversized = new Set([31, 37, 43, 49]);
    let pull = 0;
    const builds = new IdleBuilds<Row>({
        connected: () => true,
        owns: () => true,
        build: (row) => { row.built = true; if (oversized.has(row.index)) pull += 600; },
        commit: () => {},
        indexAt: (offset) => Math.max(0, Math.min(59, Math.floor((offset + pull) / 100))),
        scroller: () => ({ scrollTop: 2000, clientHeight: 600 }) as HTMLElement,
        shift: () => 0,
        passPending: () => false,
        shellsIn: (first, last) => rows.slice(first, last + 1).filter((row) => !row.built),
        idle: () => () => {},
    });
    for (const row of rows.slice(14, 33)) if (row.index !== 31) row.built = true;
    builds.take([rows[31]]);
    // Row 56 comes into range only in the fifth round.
    expect(rows[56].built).toBe(true);
    expect(rows[57].built).toBe(false);
});

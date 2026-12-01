import { expect, test } from 'bun:test';

import { IdleBuilds } from './transcriptIdleBuild';

type Row = { index: number; built: boolean; sticky: boolean; carrier: HTMLElement };

const stand = () => {
    const rows: Row[] = Array.from({ length: 40 }, (_, index) => ({ index, built: false, sticky: false, carrier: { offsetHeight: 100 } as HTMLElement }));
    const order: number[] = [];
    let pending: ((budget: number) => void) | null = null;
    let passPending = false;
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
        idle: (run) => { pending = run; return () => { pending = null; }; },
    });
    const idle = (budget: number) => { const run = pending; pending = null; run?.(budget); };
    return { rows, order, builds, idle, waiting: () => pending !== null, setPassPending: (value: boolean) => { passPending = value; } };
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
        idle: () => () => {},
    });
    builds.take([rows[31], rows[36], rows[39]]);
    // The viewport now reaches row 38 with its margin: 36 builds in the same
    // take, 39 stays for idle time.
    expect(order).toEqual([31, 36]);
});

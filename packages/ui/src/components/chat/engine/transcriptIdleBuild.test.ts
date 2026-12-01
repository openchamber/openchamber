import { expect, test } from 'bun:test';

import { IdleBuilds } from './transcriptIdleBuild';

type Row = { index: number; built: boolean; carrier: HTMLElement };

const stand = () => {
    const rows: Row[] = Array.from({ length: 40 }, (_, index) => ({ index, built: false, carrier: { offsetHeight: 100 } as HTMLElement }));
    const order: number[] = [];
    let pending: ((budget: number) => void) | null = null;
    const builds = new IdleBuilds<Row>({
        connected: () => true,
        owns: () => true,
        build: (row) => { row.built = true; order.push(row.index); },
        commit: () => {},
        // Rows 100 px tall; the viewport shows rows 20 to 25.
        indexAt: (offset) => Math.max(0, Math.min(39, Math.floor(offset / 100))),
        scroller: () => ({ scrollTop: 2000, clientHeight: 600 }) as HTMLElement,
        shift: () => 0,
        idle: (run) => { pending = run; return () => { pending = null; }; },
    });
    const idle = (budget: number) => { const run = pending; pending = null; run?.(budget); };
    return { rows, order, builds, idle, waiting: () => pending !== null };
};

test('rows about to come on screen build at once, the rest in idle time nearest first', () => {
    const { rows, order, builds, idle } = stand();
    builds.take([rows[5], rows[18], rows[22], rows[27], rows[35], rows[30]]);
    // Half a viewport around the screen (rows 17 to 29) builds in the frame.
    expect(order).toEqual([18, 22, 27]);
    idle(1000);
    expect(order).toEqual([18, 22, 27, 30, 35, 5]);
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

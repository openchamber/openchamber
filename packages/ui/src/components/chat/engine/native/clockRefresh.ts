import { shallow } from 'zustand/shallow';
import { onIdle } from '@/lib/timing/onIdle';
import type { NativeContext } from './types';

type ClockContext = Pick<NativeContext, 'toolRows' | 'settings'>;

const SLICE_MS = 4;
const TIMEOUT_MS = 120;

export const onlyClockChanged = (previous: ClockContext, next: ClockContext): boolean => previous.toolRows !== undefined
    && next.toolRows !== undefined
    && shallow({ ...previous, toolRows: null }, { ...next, toolRows: null })
    && shallow({ ...previous.toolRows, clockPaused: null }, { ...next.toolRows, clockPaused: null });

export class ClockRefresh<Row> {
    private readonly behind = new Set<Row>();
    private cancel: (() => void) | null = null;

    constructor(private readonly refresh: (row: Row) => void, private readonly commit: () => void, private readonly idle: typeof onIdle = onIdle) {}

    add(rows: Iterable<Row>): void {
        for (const row of rows) this.behind.add(row);
        this.schedule();
    }

    drop(row: Row): void {
        this.behind.delete(row);
    }

    stop(): void {
        this.cancel?.();
        this.cancel = null;
        this.behind.clear();
    }

    private schedule(): void {
        if (this.cancel || this.behind.size === 0) return;
        this.cancel = this.idle((budget) => {
            this.cancel = null;
            const until = performance.now() + Math.min(budget, SLICE_MS);
            for (const row of this.behind) {
                this.behind.delete(row);
                this.refresh(row);
                if (performance.now() >= until) break;
            }
            this.commit();
            this.schedule();
        }, TIMEOUT_MS, SLICE_MS);
    }
}

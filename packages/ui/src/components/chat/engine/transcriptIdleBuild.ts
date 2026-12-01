import { onIdle } from '@/lib/timing/onIdle';

const URGENT_BUILD_VIEWPORTS = 1;
const IDLE_SLICE_MS = 4;
const IDLE_TIMEOUT_MS = 120;

export type IdleBuildSlot = { readonly index: number; readonly built: boolean; readonly sticky: boolean; readonly carrier: Pick<HTMLElement, 'offsetHeight'> };

export type IdleBuildHost<S extends IdleBuildSlot> = {
    connected: () => boolean;
    owns: (slot: S) => boolean;
    build: (slot: S) => void;
    commit: () => void;
    indexAt: (offset: number) => number;
    scroller: () => Pick<HTMLElement, 'scrollTop' | 'clientHeight'>;
    shift: () => number;
    passPending: () => boolean;
    shellsIn: (first: number, last: number) => readonly S[];
    idle?: typeof onIdle;
};

export class IdleBuilds<S extends IdleBuildSlot> {
    private readonly queue = new Set<S>();
    private cancel: (() => void) | null = null;

    constructor(private readonly host: IdleBuildHost<S>) {}

    private viewport() {
        const scroller = this.host.scroller();
        return { top: scroller.scrollTop + this.host.shift(), height: Math.max(1, scroller.clientHeight) };
    }

    take(pending: Iterable<S>): void {
        this.queue.clear();
        for (const slot of pending) if (this.host.owns(slot) && !slot.built) this.queue.add(slot);
        let built = false;
        for (;;) {
            const { top, height } = this.viewport();
            const first = this.host.indexAt(top - height * URGENT_BUILD_VIEWPORTS);
            const last = this.host.indexAt(top + height * (1 + URGENT_BUILD_VIEWPORTS));
            const urgent = new Set([...this.queue].filter((slot) => slot.sticky));
            for (const slot of this.host.shellsIn(first, last)) urgent.add(slot);
            if (urgent.size === 0) break;
            for (const slot of urgent) {
                this.queue.delete(slot);
                this.host.build(slot);
            }
            built = true;
            if ([...urgent].every((slot) => !slot.built)) break;
        }
        if (built) this.host.commit();
        this.schedule();
    }

    stop(): void {
        this.cancel?.();
        this.cancel = null;
        this.queue.clear();
    }

    private schedule(): void {
        if (this.cancel !== null || this.queue.size === 0 || !this.host.connected()) return;
        this.cancel = (this.host.idle ?? onIdle)((budget) => {
            this.cancel = null;
            if (!this.host.connected()) return;
            if (this.host.passPending()) return;
            const until = performance.now() + Math.min(budget, IDLE_SLICE_MS);
            const { top, height } = this.viewport();
            const center = this.host.indexAt(top + height / 2);
            const queue = [...this.queue].sort((a, b) => Math.abs(a.index - center) - Math.abs(b.index - center));
            this.queue.clear();
            for (const [position, slot] of queue.entries()) {
                if (position > 0 && performance.now() >= until) this.queue.add(slot);
                else if (this.host.owns(slot) && !slot.built) {
                    this.host.build(slot);
                    this.host.commit();
                    void slot.carrier.offsetHeight;
                }
            }
            this.schedule();
        }, IDLE_TIMEOUT_MS, IDLE_SLICE_MS);
    }
}

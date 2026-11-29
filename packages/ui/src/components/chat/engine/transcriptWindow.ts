export type WindowSlot<R> = {
    readonly row: R;
    readonly carrier: HTMLElement;
    readonly index: number;
    readonly sticky: boolean;
    readonly built: boolean;
    outside: boolean;
};

export type WindowRanges = { nearStart: number; nearEnd: number; keepStart: number; keepEnd: number };

export type WindowWork<S> = { build: S[]; release: S[]; keep: S[] };

export class RowWindow<R, S extends WindowSlot<R>> {
    private readonly builtSlots = new Set<S>();
    private readonly stickyByTurn = new Map<string, S>();
    private nearStart = 0;
    private nearEnd = -1;
    private nearHeads: ReadonlySet<S> = new Set();
    private stale = true;
    private turnOf: (row: R) => string | null = () => null;

    markStale(): void {
        this.stale = true;
    }

    built(slot: S): void {
        this.builtSlots.add(slot);
    }

    forget(slot: S): void {
        this.builtSlots.delete(slot);
    }

    setStickyHeads(slots: readonly S[], turnIdOf: (row: R) => string | null): void {
        this.turnOf = turnIdOf;
        this.stickyByTurn.clear();
        for (const slot of slots) {
            const turnId = slot.sticky ? turnIdOf(slot.row) : null;
            if (turnId) this.stickyByTurn.set(turnId, slot);
        }
    }

    update(slots: readonly S[], { nearStart, nearEnd, keepStart, keepEnd }: WindowRanges): WindowWork<S> {
        const work: WindowWork<S> = { build: [], release: [], keep: [] };
        const nearHeads = this.headsOf(slots, nearStart, nearEnd);
        const keptHeads = this.headsOf(slots, keepStart, keepEnd);
        const far = (start: number, end: number) => {
            for (let index = Math.max(0, start); index <= end && index < slots.length; index += 1) {
                const slot = slots[index];
                const value = (index < nearStart || index > nearEnd) && !nearHeads.has(slot);
                if (slot.carrier.hasAttribute('data-row-far') !== value) slot.carrier.toggleAttribute('data-row-far', value);
            }
        };
        if (this.stale) {
            this.stale = false;
            far(0, slots.length - 1);
        } else {
            far(this.nearStart, this.nearEnd);
            far(nearStart, nearEnd);
            for (const head of this.nearHeads) far(head.index, head.index);
        }
        for (const head of nearHeads) {
            far(head.index, head.index);
            if (!head.built) work.build.push(head);
        }
        this.nearStart = nearStart;
        this.nearEnd = nearEnd;
        this.nearHeads = nearHeads;
        for (let index = nearStart; index <= nearEnd && index < slots.length; index += 1) {
            const slot = slots[index];
            slot.outside = false;
            if (!slot.built) work.build.push(slot);
        }
        for (const slot of this.builtSlots) {
            slot.outside = (slot.index < keepStart || slot.index > keepEnd) && !keptHeads.has(slot);
            (slot.outside ? work.release : work.keep).push(slot);
        }
        return work;
    }

    private headsOf(slots: readonly S[], start: number, end: number): Set<S> {
        const heads = new Set<S>();
        let lastTurn: string | null = null;
        for (let index = start; index <= end && index < slots.length; index += 1) {
            const turnId = this.turnOf(slots[index].row);
            if (!turnId || turnId === lastTurn) continue;
            lastTurn = turnId;
            const head = this.stickyByTurn.get(turnId);
            if (head) heads.add(head);
        }
        return heads;
    }
}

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
    private turnOf: (row: R) => string | null = () => null;
    private lastScrollHeight = 0;

    get builtCount(): number {
        return this.builtSlots.size;
    }

    recordScrollHeight(scrollHeight: number): void {
        this.lastScrollHeight = scrollHeight;
    }

    skipResize(slotCount: number, viewport: number, scrollHeight: number, keepViewports: number, slackViewports: number): boolean {
        return this.builtSlots.size >= slotCount
            && (scrollHeight <= viewport * (1 + keepViewports) || Math.abs(scrollHeight - this.lastScrollHeight) < viewport * slackViewports);
    }

    needsWindowOnRows(slotCount: number, scrollerSize: number, keepViewports: number): boolean {
        return this.builtSlots.size < slotCount || this.lastScrollHeight > Math.max(1, scrollerSize) * (1 + keepViewports);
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
        const keptHeads = this.headsOf(slots, keepStart, keepEnd);
        for (const head of this.headsOf(slots, nearStart, nearEnd)) {
            head.outside = false;
            if (!head.built) work.build.push(head);
        }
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

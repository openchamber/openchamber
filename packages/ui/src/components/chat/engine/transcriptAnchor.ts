export type AnchorSlot = { readonly key: string; readonly height: number; readonly index: number };

export type RowAnchor<S extends AnchorSlot> = { slot: S; offset: number };

export function anchorAtTop<S extends AnchorSlot>(slots: readonly S[], anchor: RowAnchor<S>, topOf: (slot: S) => number): RowAnchor<S> {
    let slot = anchor.slot;
    let top = anchor.offset;
    while (top > 0 && slot.index > 0) {
        const above = slots[slot.index - 1];
        if (above?.index !== slot.index - 1) break;
        slot = above;
        top = topOf(slot);
    }
    return slot === anchor.slot ? anchor : { slot, offset: top };
}

export function nearestKeptAnchor<S extends AnchorSlot>(previous: readonly S[], kept: ReadonlySet<string>, anchor: RowAnchor<S>): RowAnchor<S> | null {
    const index = previous.indexOf(anchor.slot);
    for (let next = index + 1; next < previous.length; next += 1) {
        if (kept.has(previous[next].key)) return { slot: previous[next], offset: anchor.offset + anchor.slot.height };
    }
    for (let back = index - 1; back >= 0; back -= 1) {
        if (kept.has(previous[back].key)) return { slot: previous[back], offset: anchor.offset - previous[back].height };
    }
    return null;
}

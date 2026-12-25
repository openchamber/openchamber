export const placeChildren = (parent: HTMLElement, nodes: readonly HTMLElement[]): void => {
    const wanted = new Set<Node>(nodes);
    let cursor: ChildNode | null = parent.firstChild;
    for (const node of nodes) {
        while (cursor && cursor !== node && !wanted.has(cursor)) {
            const stale = cursor;
            cursor = cursor.nextSibling;
            stale.remove();
        }
        if (cursor === node) cursor = cursor.nextSibling;
        else parent.insertBefore(node, cursor);
    }
    while (cursor) {
        const stale = cursor;
        cursor = cursor.nextSibling;
        stale.remove();
    }
};

export const setStyleHeight = (carrier: HTMLElement, height: number | null): void => {
    carrier.style.height = height === null ? '' : `${height}px`;
};

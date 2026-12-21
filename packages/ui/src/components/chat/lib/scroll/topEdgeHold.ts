type TopEdgeHoldOptions = {
    node: HTMLElement;
    root: Element;
    heldAtEnd: () => boolean;
};

export const holdPlaceThroughTopEdge = ({ node, root, heldAtEnd }: TopEdgeHoldOptions): (() => void) => {
    const ResizeObserverCtor = globalThis.ResizeObserver;
    if (!ResizeObserverCtor) return () => {};
    const readTop = () => (node.getClientRects().length === 0
        ? null
        : node.getBoundingClientRect().top - root.getBoundingClientRect().top);
    let top = readTop();
    const observer = new ResizeObserverCtor(() => {
        const next = readTop();
        const moved = next === null || top === null ? 0 : next - top;
        top = next;
        if (Math.abs(moved) < 1 || heldAtEnd()) return;
        node.scrollTop += moved;
    });
    observer.observe(node);
    return () => observer.disconnect();
};

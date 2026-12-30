import { GROW_DURATION_S, HeightMotion, isUnseen, prefersReducedMotion } from '../../heightMotion';

type View = { node: ChildNode; dispose(): void };

type Region = {
    readonly nodes: HTMLElement[];
    readonly element: HTMLElement;
    motion: HeightMotion | null;
};

const movable = (node: ChildNode): node is HTMLElement => node instanceof HTMLElement && !node.hasAttribute('data-oc-island');

type StateKeepingParent = Node & { moveBefore?: (node: Node, child: Node | null) => void };

// Moving an iframe the ordinary way loads it again. `moveBefore` keeps it running, but throws
// outside the document, and Safari does not have it.
const move = (parent: StateKeepingParent, node: Node, before: Node | null): void => {
    if (parent.moveBefore && parent.isConnected && node.isConnected) parent.moveBefore(node, before);
    else parent.insertBefore(node, before);
};

const adjacentRuns = (nodes: readonly HTMLElement[]): HTMLElement[][] => {
    const runs: HTMLElement[][] = [];
    let current: HTMLElement[] = [];
    for (const node of nodes) {
        if (!node.isConnected) continue;
        const previous = current[current.length - 1];
        if (previous && previous.parentNode === node.parentNode && previous.nextSibling === node) {
            current.push(node);
        } else {
            if (current.length > 0) runs.push(current);
            current = [node];
        }
    }
    if (current.length > 0) runs.push(current);
    return runs;
};

export const createPartMotions = <V extends View>() => {
    let shown = false;
    let arrived: HTMLElement[] = [];
    const regionOf = new Map<HTMLElement, Region>();
    const regionByBox = new Map<HTMLElement, Region>();
    const allowed = (node: ChildNode): node is HTMLElement => shown && movable(node) && !prefersReducedMotion();

    const unwrap = (region: Region): void => {
        for (const node of region.nodes) regionOf.delete(node);
        regionByBox.delete(region.element);
        const parent = region.element.parentNode;
        if (parent) {
            const kept = region.nodes.filter((node) => node.parentNode === region.element);
            for (const node of kept) move(parent, node, region.element);
            region.element.remove();
        }
    };

    const finishRegion = (region: Region): void => {
        if (region.motion) region.motion.finish();
        else unwrap(region);
    };

    const grow = (run: readonly HTMLElement[]): void => {
        const first = run[0];
        if (isUnseen(first) || first.parentElement?.closest('[data-height-motion]')) return;
        const previous = first.previousSibling;
        const existing = previous instanceof HTMLElement ? regionByBox.get(previous) : undefined;
        if (existing?.motion?.open) {
            for (const node of run) move(existing.element, node, null);
            existing.nodes.push(...run);
            for (const node of run) regionOf.set(node, existing);
            return;
        }
        const box = first.ownerDocument.createElement('div');
        box.className = 'flow-root';
        box.setAttribute('data-part-motion', '');
        first.before(box);
        for (const node of run) move(box, node, null);
        const region: Region = { nodes: [...run], element: box, motion: null };
        for (const node of run) regionOf.set(node, region);
        regionByBox.set(box, region);
        region.motion = new HeightMotion({
            element: box,
            from: 0,
            open: true,
            durationS: GROW_DURATION_S,
            fold: false,
            natural: () => box.scrollHeight,
            viewport: () => box.closest('[data-transcript]')?.getBoundingClientRect() ?? null,
            onRest: () => {
                region.motion = null;
                unwrap(region);
            },
        });
    };

    return {
        enter(node: ChildNode): void {
            if (allowed(node)) arrived.push(node);
        },
        arrange(nodes: readonly ChildNode[]): readonly ChildNode[] {
            if (regionByBox.size === 0) return nodes;
            const arranged: ChildNode[] = [];
            let index = 0;
            while (index < nodes.length) {
                const node = nodes[index];
                const region = node instanceof HTMLElement ? regionOf.get(node) : undefined;
                if (!region) {
                    arranged.push(node);
                    index += 1;
                    continue;
                }
                const intact = region.nodes.every((member, offset) => nodes[index + offset] === member);
                if (intact) {
                    arranged.push(region.element);
                    index += region.nodes.length;
                } else {
                    finishRegion(region);
                    arranged.push(node);
                    index += 1;
                }
            }
            return arranged;
        },
        leave(view: V): void {
            const node = view.node;
            if (node instanceof HTMLElement) {
                const region = regionOf.get(node);
                if (region) finishRegion(region);
            }
            view.dispose();
            node.remove();
        },
        settle(rollingPreview = false): void {
            if (rollingPreview) {
                for (const region of new Set(regionOf.values())) finishRegion(region);
            } else {
                const fresh = arrived.filter((node) => !regionOf.has(node));
                for (const run of adjacentRuns(fresh)) grow(run);
            }
            arrived = [];
            shown = true;
        },
        dispose(): void {
            for (const region of new Set(regionOf.values())) finishRegion(region);
        },
    };
};

import { GROW_DURATION_S, HeightMotion, prefersReducedMotion } from '../../heightMotion';

type View = { node: ChildNode; dispose(): void };

type Region = {
    readonly nodes: readonly HTMLElement[];
    readonly element: HTMLElement;
    readonly wrapper: boolean;
    motion: HeightMotion | null;
};

const movable = (node: ChildNode): node is HTMLElement => node instanceof HTMLElement && !node.hasAttribute('data-oc-island');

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
    let wrapperCount = 0;
    const allowed = (node: ChildNode): node is HTMLElement => shown && movable(node) && !prefersReducedMotion();

    const unwrap = (region: Region): void => {
        for (const node of region.nodes) regionOf.delete(node);
        if (!region.wrapper) return;
        wrapperCount -= 1;
        const parent = region.element.parentNode;
        if (parent) {
            const kept = region.nodes.filter((node) => node.parentNode === region.element);
            if (kept.length > 0) region.element.replaceWith(...kept);
            else region.element.remove();
        }
    };

    const finishRegion = (region: Region): void => {
        if (region.motion) region.motion.finish();
        else unwrap(region);
    };

    const grow = (run: readonly HTMLElement[]): void => {
        const wrapper = run.length > 1;
        let element: HTMLElement;
        if (wrapper) {
            const box = run[0].ownerDocument.createElement('div');
            box.className = 'flow-root';
            box.setAttribute('data-part-motion', '');
            run[0].before(box);
            box.append(...run);
            element = box;
            wrapperCount += 1;
        } else {
            element = run[0];
        }
        const region: Region = { nodes: run, element, wrapper, motion: null };
        for (const node of run) regionOf.set(node, region);
        region.motion = new HeightMotion({
            element,
            from: 0,
            open: true,
            durationS: GROW_DURATION_S,
            fold: false,
            natural: () => element.scrollHeight,
            viewport: () => element.closest('[data-transcript]')?.getBoundingClientRect() ?? null,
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
            if (wrapperCount === 0) return nodes;
            const arranged: ChildNode[] = [];
            let index = 0;
            while (index < nodes.length) {
                const node = nodes[index];
                const region = node instanceof HTMLElement ? regionOf.get(node) : undefined;
                if (!region?.wrapper) {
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

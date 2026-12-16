import { GROW_DURATION_S, HeightMotion, prefersReducedMotion } from '../../heightMotion';

type View = { node: ChildNode; dispose(): void };

const movable = (node: ChildNode): node is HTMLElement => node instanceof HTMLElement && !node.hasAttribute('data-oc-island');

export const createPartMotions = <V extends View>() => {
    let shown = false;
    let arrived: HTMLElement[] = [];
    const moving = new Map<HTMLElement, HeightMotion>();
    const allowed = (node: ChildNode): node is HTMLElement => shown && movable(node) && !prefersReducedMotion();

    const grow = (element: HTMLElement): void => {
        moving.set(element, new HeightMotion({
            element,
            from: 0,
            open: true,
            durationS: GROW_DURATION_S,
            fold: false,
            natural: () => element.scrollHeight,
            viewport: () => element.closest('[data-transcript]')?.getBoundingClientRect() ?? null,
            onRest: () => { moving.delete(element); },
        }));
    };

    return {
        enter(node: ChildNode): void {
            if (allowed(node)) arrived.push(node);
        },
        leave(view: V): void {
            const node = view.node;
            if (node instanceof HTMLElement) moving.get(node)?.finish();
            view.dispose();
            node.remove();
        },
        settle(rollingPreview = false): void {
            if (rollingPreview) {
                for (const motion of moving.values()) motion.finish();
            } else {
                for (const node of arrived) grow(node);
            }
            arrived = [];
            shown = true;
        },
        dispose(): void {
            for (const motion of [...moving.values()]) motion.finish();
        },
    };
};

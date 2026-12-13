import { GROW_DURATION_S, HeightMotion, endsTranscript, prefersReducedMotion, revealDown } from '../../heightMotion';

type View = { node: ChildNode; dispose(): void };

type Moving<V> = { motion: HeightMotion | null; view: V | null; key: string | null };

const movable = (node: ChildNode): node is HTMLElement => node instanceof HTMLElement && !node.hasAttribute('data-oc-island');

export const createPartMotions = <V extends View>() => {
    let shown = false;
    let arrived: HTMLElement[] = [];
    const moving = new Map<HTMLElement, Moving<V>>();
    const leaving = new Map<string, HTMLElement>();
    const allowed = (node: ChildNode): node is HTMLElement => shown && movable(node) && !prefersReducedMotion();

    const track = (element: HTMLElement, open: boolean): Moving<V> => {
        const record: Moving<V> = { motion: null, view: null, key: null };
        record.motion = new HeightMotion({
            element,
            from: open ? 0 : null,
            open,
            durationS: GROW_DURATION_S,
            fold: false,
            natural: () => element.scrollHeight,
            viewport: () => element.closest('[data-transcript]')?.getBoundingClientRect() ?? null,
            onRest: (opened) => {
                moving.delete(element);
                if (opened) return;
                if (record.key !== null && leaving.get(record.key) === element) leaving.delete(record.key);
                record.view?.dispose();
                element.remove();
            },
        });
        moving.set(element, record);
        return record;
    };

    return {
        enter(node: ChildNode): void {
            if (allowed(node)) arrived.push(node);
        },
        revive(key: string): V | undefined {
            const element = leaving.get(key);
            const record = element ? moving.get(element) : undefined;
            if (!record?.view) return undefined;
            leaving.delete(key);
            const { view } = record;
            record.view = null;
            record.key = null;
            record.motion?.show();
            return view;
        },
        leave(key: string, view: V): void {
            const node = view.node;
            if (!allowed(node)) {
                if (node instanceof HTMLElement) moving.get(node)?.motion?.finish();
                view.dispose();
                node.remove();
                return;
            }
            const record = moving.get(node) ?? track(node, false);
            record.view = view;
            record.key = key;
            leaving.set(key, node);
            record.motion?.hide();
        },
        keepPlace(parent: Node, wanted: readonly ChildNode[]): ChildNode[] {
            const placed = [...wanted];
            if (leaving.size === 0) return placed;
            const kept = new Set<ChildNode>(wanted);
            const left = new Set<ChildNode>(leaving.values());
            for (const node of [...parent.childNodes].filter((child) => left.has(child))) {
                let next = node.nextSibling;
                while (next && !kept.has(next)) next = next.nextSibling;
                placed.splice(next ? placed.indexOf(next) : placed.length, 0, node);
                kept.add(node);
            }
            return placed;
        },
        settle(order: readonly ChildNode[]): void {
            const last = order[order.length - 1];
            for (const node of arrived) {
                if (node === last && endsTranscript(node)) revealDown(node);
                else track(node, true);
            }
            arrived = [];
            shown = true;
        },
        dispose(): void {
            for (const record of [...moving.values()]) record.motion?.finish();
        },
    };
};

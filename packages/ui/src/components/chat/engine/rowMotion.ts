import type { TimelineRow } from '../lib/turns/timelineRows';
import { FOLD_DURATION_S, GROW_DURATION_S, HeightMotion, prefersReducedMotion, type MotionViewport } from './heightMotion';
import { placeChildren } from './placeChildren';
import { onNextFrame } from '@/lib/timing/onNextFrame';

export type RowsMotionIntent =
    | { readonly kind: 'still' }
    | { readonly kind: 'fold'; readonly headerKey: string; readonly play: boolean };

interface MotionSlot {
    readonly key: string;
    readonly row: TimelineRow;
    readonly carrier: HTMLDivElement;
    readonly node: HTMLDivElement;
    readonly built: boolean;
    readonly height: number;
    readonly sticky: boolean;
}

type Region<S> = {
    readonly slots: readonly S[];
    readonly element: HTMLElement;
    readonly wrapper: boolean;
    readonly fold: boolean;
    afterKey: string | null;
    motion: HeightMotion | null;
};

export type RowsChange<S> = {
    readonly previous: readonly S[];
    readonly next: readonly S[];
    readonly fresh: ReadonlySet<S>;
    readonly removed: readonly S[];
    readonly live: boolean;
};

type RowMotionsDeps<S> = {
    readonly viewport: () => MotionViewport | null;
    readonly destroy: (slot: S) => void;
    readonly replace: () => void;
};

const turnOf = (row: TimelineRow): string | null => (row.kind === 'ungrouped' ? null : row.entry.turn.turnId);

const growsIn = (row: TimelineRow): boolean => (
    row.kind !== 'turn-line' && row.kind !== 'earlier-lines' && !(row.kind === 'turn-message' && (row.slice?.from?.offset ?? 0) > 0)
);

export const promptPartsChanged = (previous: TimelineRow, next: TimelineRow): boolean => (
    previous.kind === 'turn-head' && next.kind === 'turn-head'
    && previous.entry.turn.userMessage.parts !== next.entry.turn.userMessage.parts
);

const takeWhile = <T>(items: readonly T[], member: (item: T) => boolean): T[] => {
    const stop = items.findIndex((item) => !member(item));
    return stop < 0 ? [...items] : items.slice(0, stop);
};

const runs = <S extends MotionSlot>(slots: readonly S[], member: (slot: S, index: number) => boolean): S[][] => {
    const found: S[][] = [];
    let run: S[] = [];
    const close = () => {
        if (run.length > 0) found.push(run);
        run = [];
    };
    for (const [index, slot] of slots.entries()) {
        if (!member(slot, index)) {
            close();
            continue;
        }
        if (slot.sticky || run[0]?.sticky || (run.length > 0 && turnOf(run[0].row) !== turnOf(slot.row))) close();
        run.push(slot);
    }
    close();
    return found;
};

export class RowMotions<S extends MotionSlot> {
    private readonly deps: RowMotionsDeps<S>;
    private readonly regionOf = new Map<S, Region<S>>();
    private readonly closingAfter = new Map<string, Region<S>[]>();
    private readonly departing = new Set<S>();
    private intents: RowsMotionIntent[] = [];
    private cancelIntents: (() => void) | null = null;

    constructor(deps: RowMotionsDeps<S>) {
        this.deps = deps;
    }

    intend(intent: RowsMotionIntent): void {
        this.intents.push(intent);
        if (this.cancelIntents !== null) return;
        this.cancelIntents = onNextFrame(() => {
            this.cancelIntents = null;
            this.intents = [];
        });
    }

    moving(): boolean {
        return this.regionOf.size > 0;
    }

    holds(slot: S): boolean {
        return this.regionOf.has(slot);
    }

    presentedSize(slot: S): number | null {
        const region = this.regionOf.get(slot);
        if (!region?.motion) return null;
        if (!region.wrapper) return region.motion.height;
        const box = slot.carrier.getBoundingClientRect();
        return Math.min(box.height, Math.max(0, region.element.getBoundingClientRect().bottom - box.top));
    }

    arrange(slots: readonly S[]): HTMLElement[] {
        const nodes: HTMLElement[] = [];
        const place = (region: Region<S>) => {
            nodes.push(region.element);
            if (region.wrapper) placeChildren(region.element, region.slots.map((slot) => slot.carrier));
        };
        for (const slot of slots) {
            const region = this.regionOf.get(slot);
            if (!region?.wrapper) nodes.push(slot.carrier);
            else if (!nodes.includes(region.element)) place(region);
            for (const closing of this.closingAfter.get(slot.key) ?? []) place(closing);
        }
        return nodes;
    }

    plan(change: RowsChange<S>, promptHeights?: Map<S, number>): ReadonlySet<S> {
        const intents = this.intents;
        this.intents = [];
        const kept = new Set<S>();
        const cut = new Set<S>();
        const listed = new Set<S>();
        const rolling = new Set<string>();
        for (const slot of change.next) {
            listed.add(slot);
            const { row } = slot;
            if (row.kind === 'turn-group' && row.preview && row.more) rolling.add(row.key);
        }
        const removed = new Set(change.removed);
        this.reverseRevived(listed);
        const still = !change.live || prefersReducedMotion() || intents.some((intent) => intent.kind === 'still');
        const replaces = ({ row }: S) => row.kind === 'turn-message' && row.previewGroup !== undefined && rolling.has(row.previewGroup);
        for (const [slot, region] of this.regionOf) {
            if (!region.fold && replaces(slot) && region.motion?.open) region.motion.finish();
        }
        for (const slot of change.removed) {
            const region = this.regionOf.get(slot);
            if (!region) continue;
            if (still || replaces(slot) || region.slots.some((member) => listed.has(member))) {
                region.motion?.finish();
                cut.add(slot);
                continue;
            }
            this.close(region, change.previous, listed);
            if (region.motion?.open === false) for (const member of region.slots) kept.add(member);
        }
        if (still) return kept;
        const claimed = new Set<S>(kept);
        for (const slot of change.removed) if (replaces(slot)) claimed.add(slot);
        for (const intent of intents) {
            if (intent.kind === 'fold') this.fold(intent, change, { listed, removed, claimed, kept });
        }
        const firstOld = change.next.findIndex((slot) => !change.fresh.has(slot));
        const growing = (slot: S, index: number) => firstOld >= 0 && index > firstOld && change.fresh.has(slot) && !claimed.has(slot) && slot.built
            && !(slot.row.kind === 'turn-message' && slot.row.rollingPreview) && growsIn(slot.row);
        for (const run of runs(change.next, growing)) {
            const above = change.next[change.next.indexOf(run[0]) - 1];
            const gap = this.handedOver(above?.row, run);
            const from = promptHeights?.get(above);
            if (gap && from !== undefined) promptHeights?.set(above, Math.max(0, from - gap));
            this.start(run, true, false, null, gap);
        }
        const shrinking = (slot: S) => removed.has(slot) && !claimed.has(slot) && !this.regionOf.has(slot) && growsIn(slot.row);
        for (const run of runs(change.previous, shrinking)) this.startClosing(run, false, change.previous, listed, kept, run.some((slot) => cut.has(slot)));
        if (promptHeights) for (const [slot, from] of promptHeights) this.regrow(slot, from);
        return kept;
    }

    private regrow(slot: S, from: number): void {
        if (this.regionOf.has(slot) || !slot.carrier.isConnected || Math.abs(slot.node.offsetHeight - from) < 1) return;
        this.start([slot], true, false, null, from);
    }

    finishAll(): void {
        for (const region of new Set(this.regionOf.values())) region.motion?.finish();
    }

    private fold(intent: Extract<RowsMotionIntent, { kind: 'fold' }>, change: RowsChange<S>, sets: { listed: ReadonlySet<S>; removed: ReadonlySet<S>; claimed: Set<S>; kept: Set<S> }): void {
        const header = change.next.find((slot) => slot.key === intent.headerKey);
        if (!header) return;
        const opened = takeWhile(change.next.slice(change.next.indexOf(header) + 1), (slot) => change.fresh.has(slot));
        const below = change.previous.slice(change.previous.indexOf(header) + 1);
        const turn = turnOf(header.row);
        const leaving = header.row.kind === 'turn-fold'
            ? below.filter((slot) => sets.removed.has(slot) && turnOf(slot.row) === turn)
            : takeWhile(below, (slot) => sets.removed.has(slot));
        for (const slot of [...opened, ...leaving]) sets.claimed.add(slot);
        if (!intent.play) return;
        for (const run of runs(opened, (slot) => slot.built)) this.start(run, true, true, null);
        const left = new Set(leaving.filter((slot) => !sets.kept.has(slot)));
        for (const run of runs(change.previous, (slot) => left.has(slot))) this.startClosing(run, true, change.previous, sets.listed, sets.kept);
    }

    private reverseRevived(listed: ReadonlySet<S>): void {
        for (const region of new Set(this.regionOf.values())) {
            if (region.motion?.open !== false) continue;
            const revived = region.slots.filter((slot) => listed.has(slot));
            if (revived.length === 0) continue;
            for (const slot of revived) this.departing.delete(slot);
            if (revived.length < region.slots.length) {
                region.motion.finish();
                continue;
            }
            this.forgetClosing(region);
            region.motion.show();
        }
    }

    private close(region: Region<S>, previous: readonly S[], listed: ReadonlySet<S>): void {
        const before = previous[previous.indexOf(region.slots[0]) - 1];
        if (!before || !listed.has(before)) {
            region.motion?.finish();
            return;
        }
        region.afterKey = before.key;
        this.closingAfter.set(before.key, [...(this.closingAfter.get(before.key) ?? []), region]);
        for (const slot of region.slots) this.departing.add(slot);
        region.motion?.hide();
    }

    private startClosing(slots: S[], fold: boolean, previous: readonly S[], listed: ReadonlySet<S>, kept: Set<S>, measure = false): void {
        const before = previous[previous.indexOf(slots[0]) - 1];
        if (!before || !listed.has(before)) return;
        const region = this.start(slots, false, fold, before.key, 0, measure);
        this.closingAfter.set(before.key, [...(this.closingAfter.get(before.key) ?? []), region]);
        for (const slot of slots) {
            this.departing.add(slot);
            kept.add(slot);
        }
    }

    private cachedPb2Px: number | null = null;

    private pb2Px(element: HTMLElement): number {
        if (this.cachedPb2Px !== null) return this.cachedPb2Px;
        const root = element.ownerDocument.documentElement;
        const rootSize = Number.parseFloat(getComputedStyle(root).fontSize);
        const value = Number.isFinite(rootSize) && rootSize > 0 ? rootSize * 0.5 : 8;
        this.cachedPb2Px = value;
        return value;
    }

    private handedOver(above: TimelineRow | undefined, run: readonly S[]): number {
        const last = run[run.length - 1];
        if (!above || above.kind === 'ungrouped' || last.row.kind === 'ungrouped' || above.gapBelow || !last.row.gapBelow || turnOf(above) !== turnOf(last.row)) return 0;
        const wrapper = last.node.querySelector<HTMLElement>('[data-row-key]');
        if (!wrapper) return 0;
        const inline = wrapper.style.paddingBottom;
        if (inline) return Number.parseFloat(inline) || 0;
        if (wrapper.classList.contains('pb-2')) return this.pb2Px(wrapper);
        return Number.parseFloat(getComputedStyle(wrapper).paddingBottom) || 0;
    }

    private start(slots: readonly S[], open: boolean, fold: boolean, afterKey: string | null, gap = 0, measure = false): Region<S> {
        for (const slot of slots) this.regionOf.get(slot)?.motion?.finish();
        const wrapper = slots.length > 1;
        const element = wrapper ? document.createElement('div') : slots[0].carrier;
        if (wrapper) element.setAttribute('data-row-motion', '');
        const region: Region<S> = { slots, element, wrapper, fold, afterKey, motion: null };
        for (const slot of slots) this.regionOf.set(slot, region);
        const natural = wrapper
            ? () => slots.reduce((total, slot) => total + slot.carrier.offsetHeight, 0)
            : () => slots[0].node.offsetHeight;
        region.motion = new HeightMotion({
            element,
            from: open ? gap : measure ? null : slots.reduce((total, slot) => total + Math.max(0, slot.height), 0),
            open,
            durationS: fold ? FOLD_DURATION_S : GROW_DURATION_S,
            fold,
            natural,
            viewport: this.deps.viewport,
            onRest: (opened) => this.rest(region, opened),
        });
        return region;
    }

    private forgetClosing(region: Region<S>): void {
        if (region.afterKey === null) return;
        const rest = (this.closingAfter.get(region.afterKey) ?? []).filter((candidate) => candidate !== region);
        if (rest.length > 0) this.closingAfter.set(region.afterKey, rest);
        else this.closingAfter.delete(region.afterKey);
        region.afterKey = null;
    }

    private rest(region: Region<S>, opened: boolean): void {
        this.forgetClosing(region);
        for (const slot of region.slots) {
            if (this.regionOf.get(slot) === region) this.regionOf.delete(slot);
            if (opened || !this.departing.delete(slot)) continue;
            this.deps.destroy(slot);
        }
        if (region.wrapper) region.element.remove();
        this.deps.replace();
    }
}

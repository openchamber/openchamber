import type { TimelineRow } from '../lib/turns/timelineRows';
import { estimateTimelineRowSize, type RowSizeMetrics } from '../lib/turns/rowSizeEstimate';
import { readColumnWidth, readToolLineHeight } from '../timeline/timelineMetrics';
import { readRememberedRowHeight, rememberRowHeight } from './rowHeightMemory';
import { RowWindow } from './transcriptWindow';
import { IdleBuilds } from './transcriptIdleBuild';
import { anchorAtEdge, nearestKeptAnchor, slotOfNode, type RowAnchor } from './transcriptAnchor';
import { afterDelay } from '@/lib/timing/afterDelay';
import { onEachFrame } from '@/lib/timing/onEachFrame';
import { placeChildren, setStyleHeight } from './placeChildren';
import { promptPartsChanged, RowMotions, type RowsMotionIntent } from './rowMotion';

const DEFAULT_ROW_ESTIMATE_PX = 320;
const BUILD_VIEWPORTS = 1.5;
const KEEP_VIEWPORTS = 3;
const WINDOW_SLACK_VIEWPORTS = 0.25;
const INITIAL_BUILD_VIEWPORTS = 1.25;
const INSERT_BUILD_VIEWPORTS = 1.5;
const AT_END_BAND_PX = 40;
const TOUCH_SCROLL_REST_MS = 150;
const TOUCH_IMMEDIATE_VIEWPORTS = 2;

const TRANSCRIPT_LIST_CLASS = 'oc-transcript-list';
const TRANSCRIPT_ROW_CLASS = 'oc-transcript-row';

export type ListMetrics = { readonly headerSize: number; readonly footerSize: number };

export interface RowRenderer {
    build(slot: RowSlotView): void;
    update(slot: RowSlotView): void;
    release(slot: RowSlotView): void;
    commit(): void;
}

export interface RowSlotView {
    readonly key: string;
    readonly row: TimelineRow;
    readonly node: HTMLDivElement;
}

type Slot = {
    key: string;
    row: TimelineRow;
    carrier: HTMLDivElement;
    node: HTMLDivElement;
    built: boolean;
    height: number;
    rawEstimate: number;
    estimate: number;
    sticky: boolean;
    outside: boolean;
    index: number;
};

export type TranscriptListOptions = {
    scroller: HTMLElement;
    list: HTMLElement;
    header: HTMLElement;
    footer: HTMLElement;
    memoryScope: string;
    renderer: RowRenderer;
    sizeAnchoring: () => boolean;
    onTotalSize: () => void;
    onIsAtEndChange: (isAtEnd: boolean) => void;
    onMetricsChange: (metrics: ListMetrics) => void;
    sizeMetrics: () => Pick<RowSizeMetrics, 'showReasoningTraces' | 'collapsibleThinkingBlocks' | 'collapsibleUserMessages'>;
    touchLayout: () => boolean;
};

export type TranscriptListState = {
    readonly data: readonly TimelineRow[];
    readonly scroll: number;
    readonly scrollLength: number;
    readonly contentLength: number;
    readonly positionAtIndex: (index: number) => number | undefined;
    readonly sizeAtIndex: (index: number) => number | undefined;
    readonly listen: (type: 'totalSize', callback: (value: number) => void) => () => void;
};

type Anchor = RowAnchor<Slot>;

const turnIdOf = (row: TimelineRow): string | null => (row.kind === 'ungrouped' ? null : row.entry.turn.turnId);

export class TranscriptList {
    private readonly options: TranscriptListOptions;
    private slots: Slot[] = [];
    private rowList: readonly TimelineRow[] = [];
    private readonly slotByKey = new Map<string, Slot>();
    private readonly slotByCarrier = new WeakMap<Element, Slot>();
    private readonly groups = new Map<string, HTMLDivElement>();
    private readonly holds = new Map<string, number>();
    private readonly totalSizeListeners = new Set<(value: number) => void>();
    private readonly resizeObserver: ResizeObserver;
    private readonly listObserver: ResizeObserver;
    private readonly window = new RowWindow<TimelineRow, Slot>();
    private layoutPending = false;
    private windowTop = Number.NaN;
    private cancelWindowFrame: (() => void) | null = null;
    private readonly idleBuilds = new IdleBuilds<Slot>({ connected: () => this.connected, owns: (slot) => this.slotByKey.get(slot.key) === slot, build: (slot) => this.buildSlot(slot),
        commit: () => this.options.renderer.commit(), indexAt: (offset) => this.indexAtOffset(offset), scroller: () => this.options.scroller, shift: () => this.deferredShift, passPending: () => this.cancelWindowFrame !== null, shellsIn: (first, last) => this.slots.slice(first, last + 1).filter((slot) => !slot.built) });
    private readonly pendingRelease = new Set<Slot>();
    private readonly motions = new RowMotions<Slot>({ viewport: () => this.options.scroller.getBoundingClientRect(), destroy: (slot) => this.destroySlot(slot),
        replace: () => { this.placeSlots(); this.options.renderer.commit(); this.requestWindow(); } });
    private cancelBuildFrame: (() => void) | null = null;
    private connected = false;
    private initialized = false;
    private atEnd = true;
    private headerSize = 0;
    private footerSize = 0;
    private scrollerSize = 0;
    private columnMetrics: RowSizeMetrics | null = null;
    private disposed = false;
    private lastScrollAt = 0;
    private deferredShift = 0;
    private readerMovesUp = false;
    private cancelRest: (() => void) | null = null;
    private knownListWidth = 0;
    private anchor: Anchor | null = null;
    private ownScrollTop: number | null = null;
    private lastScrollEnd = 0;
    private lastScrollTop = 0;

    constructor(options: TranscriptListOptions) {
        this.options = options;
        options.list.classList.add(TRANSCRIPT_LIST_CLASS);
        this.resizeObserver = new ResizeObserver((entries) => this.onRowsResized(entries));
        this.listObserver = new ResizeObserver((entries) => this.onFrameResized(entries));
    }

    connect(): void {
        if (this.connected || this.disposed) return;
        this.connected = true;
        const { scroller, list, header, footer } = this.options;
        this.listObserver.observe(list);
        this.listObserver.observe(header);
        this.listObserver.observe(footer);
        this.listObserver.observe(scroller);
        for (const slot of this.slots) this.observe(slot);
        scroller.addEventListener('scroll', this.onScroll, { passive: true });
        list.addEventListener('focusout', this.retryRelease);
        this.requestWindow();
    }

    disconnect(): void {
        if (!this.connected) return;
        this.connected = false;
        this.options.scroller.removeEventListener('scroll', this.onScroll);
        this.options.list.removeEventListener('focusout', this.retryRelease);
        this.cancelWindowFrame?.();
        this.cancelWindowFrame = null;
        this.resizeObserver.disconnect();
        this.listObserver.disconnect();
        this.cancelBuildFrame?.();
        this.idleBuilds.stop();
        this.cancelBuildFrame = null;
        this.cancelRest?.();
        this.cancelRest = null;
        this.readerMovesUp = false;
        this.motions.finishAll();
        const pending = this.takeDeferredShift();
        if (pending !== 0) this.options.scroller.scrollTop += pending;
        this.pendingRelease.clear();
    }

    dispose(): void {
        this.disconnect();
        this.disposed = true;
        for (const slot of this.slots) if (slot.built) this.options.renderer.release(slot);
        this.options.renderer.commit();
        this.slots = [];
        this.rowList = [];
        this.slotByKey.clear();
        this.groups.clear();
        this.options.list.textContent = '';
    }

    get rows(): readonly TimelineRow[] {
        return this.rowList;
    }

    setRows(rows: readonly TimelineRow[], stickyIndices: readonly number[] | undefined): void {
        if (this.disposed) return;
        const sticky = new Set(stickyIndices ?? []);
        const previous = this.slots;
        const next: Slot[] = [];
        const fresh = new Set<Slot>();
        const seen = new Set<string>();
        const renderer = this.options.renderer;
        const live = this.initialized && this.connected, promptHeights = new Map<Slot, number>();
        rows.forEach((row, index) => {
            seen.add(row.key);
            let slot = this.slotByKey.get(row.key);
            if (!slot) {
                slot = this.createSlot(row);
                fresh.add(slot);
            } else if (slot.row !== row) {
                const from = live && slot.built && promptPartsChanged(slot.row, row) ? slot.node.offsetHeight : null;
                slot.row = row;
                this.refreshShellHeight(slot);
                if (slot.built) renderer.update(slot);
                if (from !== null) promptHeights.set(slot, from);
            }
            const shouldStick = sticky.has(index);
            if (slot.sticky !== shouldStick) {
                slot.sticky = shouldStick;
                slot.carrier.toggleAttribute('data-sticky-row', shouldStick);
            }
            slot.index = index;
            next.push(slot);
        });
        this.window.setStickyHeads(next, turnIdOf);
        const removed = previous.filter((slot) => !seen.has(slot.key));
        if (this.anchor && removed.includes(this.anchor.slot)) this.anchor = nearestKeptAnchor(previous, seen, this.anchor);
        this.slots = next;
        this.rowList = rows;
        this.placeSlots();
        if (!this.initialized && next.length > 0) {
            this.initialized = true;
            this.buildFromEnd();
        } else if (fresh.size > 0) {
            this.buildBesideBuilt(fresh);
        }
        const leaving = this.motions.plan({ previous, next, fresh, removed, live }, promptHeights);
        for (const slot of removed) if (!leaving.has(slot)) this.destroySlot(slot);
        if (this.motions.moving()) this.placeSlots();
        renderer.commit();
        this.layoutPending = true;
        if (this.window.needsWindowOnRows(this.slots.length, this.scrollerSize, KEEP_VIEWPORTS)) this.requestWindow();
    }

    ensureBuilt(index: number): HTMLDivElement | null {
        const slot = this.slots[index];
        if (!slot) return null;
        if (!slot.built) {
            this.buildSlot(slot);
            this.options.renderer.commit();
        }
        return slot.carrier;
    }

    nodeForKey(key: string): HTMLDivElement | null {
        return this.slotByKey.get(key)?.node ?? null;
    }

    intendMotion(intent: RowsMotionIntent): void {
        this.motions.intend(intent);
    }

    hold(keys: readonly string[]): () => void {
        const held = [...keys];
        let built = false;
        for (const key of held) {
            this.holds.set(key, (this.holds.get(key) ?? 0) + 1);
            const slot = this.slotByKey.get(key);
            if (slot && !slot.built) {
                this.buildSlot(slot);
                built = true;
            }
        }
        if (built) this.options.renderer.commit();
        let released = false;
        return () => {
            if (released) return;
            released = true;
            for (const key of held) {
                const count = (this.holds.get(key) ?? 0) - 1;
                if (count > 0) this.holds.set(key, count);
                else this.holds.delete(key);
            }
            this.retryRelease();
            this.requestWindow();
        };
    }

    rowKeyOfNode(node: Node | null): string | null {
        return slotOfNode(node, this.options.list, this.slotByCarrier)?.key ?? null;
    }

    indexOfKey(key: string): number {
        return this.slots.findIndex((slot) => slot.key === key);
    }

    getState(): TranscriptListState {
        const { scroller } = this.options;
        return {
            data: this.rows,
            scroll: scroller.scrollTop + this.deferredShift,
            scrollLength: scroller.clientHeight,
            contentLength: scroller.scrollHeight + Math.min(this.deferredShift, 0),
            positionAtIndex: (index) => {
                const slot = this.slots[index];
                return slot ? this.carrierTop(slot) - this.listTop() : undefined;
            },
            sizeAtIndex: (index) => {
                const slot = this.slots[index];
                return slot ? this.motions.presentedSize(slot) ?? slot.carrier.offsetHeight : undefined;
            },
            listen: (_type, callback) => (this.totalSizeListeners.add(callback), () => { this.totalSizeListeners.delete(callback); }),
        };
    }

    scrollToEnd(animated: boolean): void {
        this.flushDeferredShift();
        const { scroller } = this.options;
        scroller.scrollTo({ top: scroller.scrollHeight, behavior: animated ? 'smooth' : 'auto' });
    }

    scrollToOffset(offset: number, animated: boolean): void {
        this.flushDeferredShift();
        this.options.scroller.scrollTo({ top: offset, behavior: animated ? 'smooth' : 'auto' });
    }

    scrollToIndex(index: number, options: { animated?: boolean; viewPosition?: number; viewOffset?: number }): boolean {
        this.flushDeferredShift();
        const carrier = this.ensureBuilt(index);
        if (!carrier) return false;
        const { scroller } = this.options;
        const top = this.carrierTop(this.slots[index]);
        const viewPosition = options.viewPosition ?? 0;
        const target = top - (options.viewOffset ?? 0) - viewPosition * (scroller.clientHeight - carrier.offsetHeight);
        scroller.scrollTo({ top: target, behavior: options.animated ? 'smooth' : 'auto' });
        return true;
    }

    takeAnchor(): void {
        if (this.connected) this.captureAnchor();
    }

    anchorNode(node: Node | null): void {
        const slot = slotOfNode(node, this.options.list, this.slotByCarrier);
        if ((node && !slot) || !this.connected || !this.options.sizeAnchoring()) return;
        const { scrollTop } = this.options.scroller;
        if (this.ownScrollTop !== null) this.ownScrollTop = scrollTop;
        this.lastScrollTop = scrollTop;
        if (!slot) this.captureAnchor();
        else this.anchor = { slot, offset: this.carrierTop(slot) - scrollTop - this.deferredShift };
    }

    readMetrics(): ListMetrics {
        return { headerSize: this.headerSize, footerSize: this.footerSize };
    }

    private readonly onScroll = (): void => {
        this.lastScrollAt = performance.now();
        const { scroller } = this.options;
        const top = scroller.scrollTop;
        const taken = this.takeScroll(top, true);
        if (this.deferredShift !== 0 && Math.min(top, top + this.deferredShift) < scroller.clientHeight * TOUCH_IMMEDIATE_VIEWPORTS) this.flushDeferredShift();
        if (!this.options.sizeAnchoring()) this.anchor = null;
        else if (taken !== 'own') {
            if (!this.anchor) this.captureAnchor();
            else if (!this.idleBuilds.settling()) this.keepAnchor(taken === 'reader');
        }
        this.reportAtEnd();
        if (Math.abs(top + this.deferredShift - this.windowTop) >= scroller.clientHeight * WINDOW_SLACK_VIEWPORTS) this.requestWindow();
    };

    private takeScroll(top: number, fromEvent: boolean): 'own' | 'clamp' | 'reader' | 'none' {
        const { scroller } = this.options;
        const end = scroller.scrollHeight - scroller.clientHeight;
        const shrank = end < this.lastScrollEnd;
        this.lastScrollEnd = end;
        const own = this.ownScrollTop;
        if (fromEvent) this.ownScrollTop = null;
        if (own !== null && Math.abs(top - own) <= 1) {
            this.lastScrollTop = top;
            return 'own';
        }
        this.ownScrollTop = null;
        const delta = top - this.lastScrollTop;
        this.lastScrollTop = top;
        if (delta === 0) return 'none';
        if (delta < 0 && shrank && top >= end - 1) return 'clamp';
        if (this.anchor && this.options.sizeAnchoring()) this.anchor.offset -= delta;
        this.readerMovesUp = delta < 0;
        if (this.readerMovesUp) this.scheduleRest();
        return 'reader';
    }

    private flushDeferredShift(): void {
        const pending = this.takeDeferredShift();
        if (pending === 0) return;
        this.options.scroller.scrollTop += pending;
        this.ownScrollTop = this.options.scroller.scrollTop;
        this.lastScrollTop = this.options.scroller.scrollTop;
    }

    private readonly retryRelease = (): void => {
        let any = false;
        for (const slot of this.slots) {
            if (!slot.outside || !slot.built) continue;
            this.pendingRelease.add(slot);
            any = true;
        }
        if (any) this.scheduleWindowWork();
    };

    private applyShift(viewportTop: number, shift: number): void {
        const { scroller } = this.options;
        const scrolling = this.options.touchLayout() && performance.now() - this.lastScrollAt < TOUCH_SCROLL_REST_MS;
        if (!scrolling || Math.min(viewportTop, viewportTop + this.deferredShift) + shift < scroller.clientHeight * TOUCH_IMMEDIATE_VIEWPORTS) {
            const pending = this.takeDeferredShift();
            scroller.scrollTop = viewportTop + shift + pending;
            this.ownScrollTop = scroller.scrollTop;
            this.lastScrollTop = scroller.scrollTop;
            return;
        }
        this.deferredShift += shift;
        this.contentNode().style.transform = `translateY(${-this.deferredShift}px)`;
        this.scheduleRest();
    }

    private stepAnchor(anchor: Anchor): Anchor {
        return anchorAtEdge(this.slots, anchor, (slot) => this.carrierTop(slot) - this.options.scroller.scrollTop - this.deferredShift, this.readerMovesUp ? this.options.scroller.clientHeight : null);
    }

    private takeDeferredShift(): number {
        const pending = this.deferredShift;
        if (pending === 0) return 0;
        this.deferredShift = 0;
        this.contentNode().style.transform = '';
        return pending;
    }

    private scheduleRest(delay = TOUCH_SCROLL_REST_MS): void {
        if (this.cancelRest) return;
        this.cancelRest = afterDelay(delay, () => {
            this.cancelRest = null;
            const wait = TOUCH_SCROLL_REST_MS - (performance.now() - this.lastScrollAt);
            if (wait > 0) return this.scheduleRest(wait);
            this.flushDeferredShift();
            if (this.readerMovesUp) this.settleAnchor();
        });
    }

    settleAnchor(): void {
        this.readerMovesUp = false;
        if (!this.connected || !this.anchor?.slot.carrier.isConnected || !this.options.sizeAnchoring() || this.motions.moving()) return;
        if (!this.idleBuilds.settling()) this.keepAnchor();
        if (this.anchor) this.anchor = this.stepAnchor(this.anchor);
    }

    private contentNode(): HTMLElement {
        return this.options.list.parentElement ?? this.options.list;
    }

    reportAtEnd(): void {
        const { scroller } = this.options;
        const atEnd = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight - Math.max(this.deferredShift, 0) <= AT_END_BAND_PX;
        if (atEnd === this.atEnd) return;
        this.atEnd = atEnd;
        this.options.onIsAtEndChange(atEnd);
    }

    private createSlot(row: TimelineRow): Slot {
        const carrier = document.createElement('div');
        carrier.className = TRANSCRIPT_ROW_CLASS;
        const node = document.createElement('div');
        node.setAttribute('data-list-row', row.key);
        carrier.appendChild(node);
        const slot: Slot = { key: row.key, row, carrier, node, built: false, height: -1, rawEstimate: 0, estimate: 0, sticky: false, outside: false, index: -1 };
        this.slotByKey.set(row.key, slot);
        this.slotByCarrier.set(carrier, slot);
        this.refreshShellHeight(slot);
        return slot;
    }

    private destroySlot(slot: Slot): void {
        this.unobserve(slot);
        this.window.forget(slot);
        if (slot.built) this.options.renderer.release(slot);
        this.pendingRelease.delete(slot);
        slot.carrier.remove();
        this.slotByKey.delete(slot.key);
    }

    private observe(slot: Slot): void {
        this.resizeObserver.observe(slot.carrier);
    }

    private unobserve(slot: Slot): void {
        this.resizeObserver.unobserve(slot.carrier);
    }

    private metrics(): RowSizeMetrics {
        if (!this.columnMetrics || this.columnMetrics.columnWidth <= 0) {
            this.columnMetrics = {
                columnWidth: Math.round(readColumnWidth(this.options.scroller)),
                lineHeight: readToolLineHeight(),
                ...this.options.sizeMetrics(),
            };
        }
        return { ...this.columnMetrics, ...this.options.sizeMetrics() };
    }

    private listWidth(): number {
        if (this.knownListWidth <= 0) this.knownListWidth = Math.round(this.options.list.clientWidth);
        return this.knownListWidth;
    }

    private refreshShellHeight(slot: Slot): void {
        const metrics = this.metrics();
        slot.rawEstimate = estimateTimelineRowSize(slot.row, metrics) ?? DEFAULT_ROW_ESTIMATE_PX;
        slot.estimate = readRememberedRowHeight(this.options.memoryScope, slot.key, this.listWidth(), slot.rawEstimate) ?? slot.rawEstimate;
        if (!slot.built) this.setShellHeight(slot, slot.estimate);
    }

    private setShellHeight(slot: Slot, height: number): void {
        setStyleHeight(slot.carrier, height);
        if (this.connected) this.observe(slot);
    }

    private buildSlot(slot: Slot): void {
        if (slot.built) return;
        slot.built = true;
        this.window.built(slot);
        this.pendingRelease.delete(slot);
        setStyleHeight(slot.carrier, null);
        slot.carrier.setAttribute('data-row-built', '');
        this.options.renderer.build(slot);
        if (this.connected) this.observe(slot);
    }

    private releaseSlot(slot: Slot): void {
        if (!slot.built || this.holds.has(slot.key) || this.motions.holds(slot)) return;
        if (slot.carrier.contains(document.activeElement)) return;
        const height = slot.carrier.offsetHeight;
        slot.built = false;
        this.window.forget(slot);
        slot.carrier.removeAttribute('data-row-built');
        this.unobserve(slot);
        this.setShellHeight(slot, height > 0 ? height : slot.estimate);
        this.options.renderer.release(slot);
    }

    private buildFromEnd(): void {
        const budget = Math.max(1, this.scrollerSize || this.options.scroller.clientHeight) * INITIAL_BUILD_VIEWPORTS;
        let total = 0;
        for (let index = this.slots.length - 1; index >= 0 && total < budget; index -= 1) {
            const slot = this.slots[index];
            total += slot.estimate;
            this.buildSlot(slot);
        }
    }

    private buildBesideBuilt(fresh: ReadonlySet<Slot>): void {
        const budget = Math.max(1, this.scrollerSize || this.options.scroller.clientHeight) * INSERT_BUILD_VIEWPORTS;
        const indices = [...fresh].map((slot) => slot.index).sort((a, b) => a - b);
        let cursor = 0;
        while (cursor < indices.length) {
            const start = indices[cursor];
            let end = start;
            while (cursor + 1 < indices.length && indices[cursor + 1] === end + 1) {
                cursor += 1;
                end += 1;
            }
            cursor += 1;
            const after = this.slots[end + 1];
            const before = this.slots[start - 1];
            if (before?.built) {
                let total = 0;
                for (let index = start; index <= end && total < budget; index += 1) {
                    total += this.slots[index].estimate;
                    this.buildSlot(this.slots[index]);
                }
            }
            if (!after || after.built) {
                let total = 0;
                for (let index = end; index >= start && total < budget; index -= 1) {
                    total += this.slots[index].estimate;
                    this.buildSlot(this.slots[index]);
                }
            }
        }
    }

    private groupFor(turnId: string): HTMLDivElement {
        let group = this.groups.get(turnId);
        if (!group) {
            group = document.createElement('div');
            group.setAttribute('data-transcript-turn', turnId);
            this.groups.set(turnId, group);
        }
        return group;
    }

    private placeSlots(): void {
        const plan: { node: HTMLElement; carriers: HTMLElement[] | null }[] = [];
        const usedGroups = new Set<HTMLDivElement>();
        let index = 0;
        while (index < this.slots.length) {
            const turnId = turnIdOf(this.slots[index].row);
            if (turnId === null) {
                for (const node of this.motions.arrange([this.slots[index]])) plan.push({ node, carriers: null });
                index += 1;
                continue;
            }
            let group = this.groupFor(turnId);
            if (usedGroups.has(group)) {
                group = document.createElement('div');
                group.setAttribute('data-transcript-turn', turnId);
            }
            usedGroups.add(group);
            const carriers: Slot[] = [];
            while (index < this.slots.length && turnIdOf(this.slots[index].row) === turnId) {
                carriers.push(this.slots[index]);
                index += 1;
            }
            plan.push({ node: group, carriers: this.motions.arrange(carriers) });
        }
        placeChildren(this.options.list, plan.map((entry) => entry.node));
        for (const entry of plan) if (entry.carriers) placeChildren(entry.node, entry.carriers);
        for (const [turnId, group] of this.groups) {
            if (!usedGroups.has(group)) this.groups.delete(turnId);
        }
    }

    private listTop(): number {
        const { scroller, list } = this.options;
        return list.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop + this.deferredShift;
    }

    private carrierTop(slot: Slot, scrollerOrigin?: number): number {
        const { scroller } = this.options;
        const element = slot.sticky && slot.carrier.parentElement && slot.carrier.parentElement !== this.options.list ? slot.carrier.parentElement : slot.carrier;
        return element.getBoundingClientRect().top + (scrollerOrigin ?? scroller.scrollTop + this.deferredShift - scroller.getBoundingClientRect().top);
    }

    private captureAnchor(): void {
        if (this.ownScrollTop === null) this.lastScrollTop = this.options.scroller.scrollTop;
        const viewportTop = this.options.scroller.scrollTop + this.deferredShift;
        const slots = this.slots;
        if (slots.length === 0) {
            this.anchor = null;
            return;
        }
        if (viewportTop <= this.listTop()) {
            this.anchor = { slot: slots[0], offset: this.carrierTop(slots[0]) - viewportTop };
            return;
        }
        const slot = slots[this.indexAtOffset(viewportTop)];
        const top = { slot, offset: this.carrierTop(slot) - viewportTop };
        this.anchor = this.readerMovesUp && !this.motions.moving() ? this.stepAnchor(top) : top;
    }

    private keepAnchor(scrolled = false): void {
        if (!this.options.sizeAnchoring()) {
            this.anchor = null;
            return;
        }
        const anchor = this.anchor;
        if (!anchor || !anchor.slot.carrier.isConnected) {
            this.captureAnchor();
            return;
        }
        const { scroller } = this.options;
        const scrollTop = scroller.scrollTop;
        if (this.takeScroll(scrollTop, false) === 'reader') scrolled = true;
        const viewportTop = scrollTop + this.deferredShift;
        const top = this.carrierTop(anchor.slot);
        const shift = top - anchor.offset - viewportTop;
        if (Math.abs(shift) >= 0.5) this.applyShift(scrollTop, shift);
        if (anchor.offset + anchor.slot.carrier.offsetHeight <= 0 || anchor.offset >= scroller.clientHeight) this.captureAnchor();
        else if (scrolled && !this.motions.moving()) this.anchor = this.stepAnchor(anchor);
    }

    private onRowsResized(entries: readonly ResizeObserverEntry[]): void {
        let changed = false;
        for (const entry of entries) {
            const slot = this.slotByCarrier.get(entry.target);
            if (!slot || this.slotByKey.get(slot.key) !== slot) continue;
            const height = entry.borderBoxSize?.[0]?.blockSize ?? slot.carrier.offsetHeight;
            const before = slot.height;
            slot.height = height;
            const width = Math.round(entry.borderBoxSize?.[0]?.inlineSize ?? 0);
            if (slot.built && height > 0 && width > 0 && !this.motions.holds(slot)) rememberRowHeight(this.options.memoryScope, slot.key, width, slot.rawEstimate, height);
            if (Math.abs(height - Math.max(0, before)) >= 0.5) changed = true;
            if (!slot.built) this.unobserve(slot);
        }
        if (changed) {
            this.keepAnchor();
            if (this.slots.length > 0 && !this.window.skipResize(this.slots.length, Math.max(1, this.options.scroller.clientHeight), this.options.scroller.scrollHeight, KEEP_VIEWPORTS, WINDOW_SLACK_VIEWPORTS)) this.requestWindow();
        }
        if (!this.options.sizeAnchoring() && this.options.scroller.scrollHeight - this.options.scroller.clientHeight - this.options.scroller.scrollTop > 1) this.options.onTotalSize();
    }

    private onFrameResized(entries: readonly ResizeObserverEntry[]): void {
        const { list, header, footer, scroller } = this.options;
        let totalChanged = false;
        let metricsChanged = false;
        let windowChanged = false;
        for (const entry of entries) {
            const size = entry.borderBoxSize?.[0]?.blockSize ?? (entry.target instanceof HTMLElement ? entry.target.offsetHeight : 0);
            if (entry.target === header && size !== this.headerSize) {
                this.headerSize = size;
                metricsChanged = true;
            } else if (entry.target === footer && size !== this.footerSize) {
                this.footerSize = size;
                metricsChanged = true;
            } else if (entry.target === scroller) {
                if (size !== this.scrollerSize) {
                    this.scrollerSize = size;
                    windowChanged = true;
                }
            } else if (entry.target === list) {
                totalChanged = true;
                const width = Math.round(entry.borderBoxSize?.[0]?.inlineSize ?? list.clientWidth);
                if (width > 0 && width !== this.knownListWidth) {
                    this.knownListWidth = width;
                    this.columnMetrics = null;
                }
            }
        }
        if (totalChanged) this.keepAnchor();
        if (metricsChanged || windowChanged || (totalChanged && this.slots.length > 0 && !this.window.skipResize(this.slots.length, Math.max(1, scroller.clientHeight), scroller.scrollHeight, KEEP_VIEWPORTS, WINDOW_SLACK_VIEWPORTS))) this.requestWindow();
        if (metricsChanged) this.options.onMetricsChange(this.readMetrics());
        if (totalChanged || metricsChanged) {
            const total = scroller.scrollHeight;
            for (const listener of this.totalSizeListeners) listener(total);
            this.options.onTotalSize();
            this.reportAtEnd();
        }
    }

    private requestWindow(): void {
        if (this.cancelWindowFrame !== null || !this.connected) return;
        let waited = false;
        this.cancelWindowFrame = onEachFrame(() => {
            if (!this.connected) {
                this.cancelWindowFrame = null;
                return false;
            }
            if (this.layoutPending && !waited) {
                waited = true;
                return true;
            }
            this.layoutPending = false;
            this.cancelWindowFrame = null;
            this.updateWindow();
            return false;
        });
    }

    private indexAtOffset(offset: number, scrollerOrigin?: number): number {
        const slots = this.slots;
        let low = 0;
        let high = slots.length - 1;
        while (low < high) {
            const middle = (low + high) >> 1;
            const slot = slots[middle];
            if (this.carrierTop(slot, scrollerOrigin) + slot.carrier.offsetHeight <= offset) low = middle + 1;
            else high = middle;
        }
        return low;
    }

    private updateWindow(schedule = true): void {
        if (this.slots.length === 0) return;
        const { scroller } = this.options;
        const viewport = Math.max(1, scroller.clientHeight);
        const top = scroller.scrollTop + this.deferredShift;
        const scrollerOrigin = top - scroller.getBoundingClientRect().top;
        this.window.recordScrollHeight(scroller.scrollHeight);
        const result = this.window.update(this.slots, {
            nearStart: this.indexAtOffset(top - viewport * BUILD_VIEWPORTS, scrollerOrigin),
            nearEnd: this.indexAtOffset(top + viewport * (1 + BUILD_VIEWPORTS), scrollerOrigin),
            keepStart: this.indexAtOffset(top - viewport * KEEP_VIEWPORTS, scrollerOrigin),
            keepEnd: this.indexAtOffset(top + viewport * (1 + KEEP_VIEWPORTS), scrollerOrigin),
        });
        this.windowTop = top;
        this.idleBuilds.take(result.build);
        for (const slot of result.release) this.pendingRelease.add(slot);
        for (const slot of result.keep) this.pendingRelease.delete(slot);
        if (schedule) this.scheduleWindowWork();
    }

    private scheduleWindowWork(): void {
        if (this.cancelBuildFrame !== null || this.pendingRelease.size === 0) return;
        this.cancelBuildFrame = onEachFrame(() => {
            this.cancelBuildFrame = null;
            if (!this.connected) return false;
            // A window pass still waiting, or a scroll since the last one (a
            // jump written in an animation frame before its scroll event),
            // decides this work again first; releases wait while the resize
            // observer has yet to keep the reader in place.
            const moved = this.options.scroller.scrollTop + this.deferredShift !== this.windowTop;
            if ((this.cancelWindowFrame !== null || moved) && !this.layoutPending) {
                this.cancelWindowFrame?.();
                this.cancelWindowFrame = null;
                this.updateWindow(false);
            }
            if (this.cancelWindowFrame === null) {
                for (const slot of this.pendingRelease) if (this.slotByKey.get(slot.key) === slot) this.releaseSlot(slot);
                this.pendingRelease.clear();
            }
            this.options.renderer.commit();
            return false;
        });
    }
}

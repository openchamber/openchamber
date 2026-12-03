import type { TimelineRowContextValue } from '../../timeline/timelineRowContext';
import type { RenderRow } from '../../timeline/types';
import type { RowRenderer, RowSlotView } from '../transcriptList';
import type { IslandHub } from './islandHub';
import { RowView } from './rows/rowView';
import type { NativeContext } from './types';

type Built = { row: RenderRow; view: RowView };

export class NativeRowRenderer implements RowRenderer {
    private readonly built = new Map<string, Built>();
    private unsubscribeTail: (() => void) | null = null;

    constructor(private readonly hub: IslandHub, private env: TimelineRowContextValue, private context: NativeContext) {
        this.subscribeTail();
    }

    setEnvironment(env: TimelineRowContextValue, context: NativeContext): void {
        if (env === this.env && context === this.context) return;
        const tailChanged = env.liveTail !== this.env.liveTail;
        this.env = env;
        this.context = context;
        if (tailChanged) this.subscribeTail();
        for (const { row, view } of this.built.values()) view.update(row, env, context);
        this.hub.commit();
    }

    build(slot: RowSlotView): void {
        this.built.set(slot.key, { row: slot.row, view: new RowView(slot.node, slot.row, this.env, this.context) });
    }

    update(slot: RowSlotView): void {
        const built = this.built.get(slot.key);
        if (!built) return;
        built.row = slot.row;
        built.view.update(slot.row, this.env, this.context);
    }

    release(slot: RowSlotView): void {
        const built = this.built.get(slot.key);
        if (!built) return;
        built.view.dispose();
        this.built.delete(slot.key);
    }

    commit(): void {
        this.hub.commit();
    }

    dispose(): void {
        this.unsubscribeTail?.();
        this.unsubscribeTail = null;
        for (const { view } of this.built.values()) view.dispose();
        this.built.clear();
        this.hub.commit();
    }

    private subscribeTail(): void {
        this.unsubscribeTail?.();
        this.unsubscribeTail = this.env.liveTail.subscribe(() => {
            for (const { view } of this.built.values()) view.refreshLive();
            this.hub.commit();
        });
    }
}

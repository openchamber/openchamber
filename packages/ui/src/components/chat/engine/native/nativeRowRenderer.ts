import type { TimelineRowContextValue } from '../../timeline/timelineRowContext';
import type { RenderRow } from '../../timeline/types';
import type { RowRenderer, RowSlotView } from '../transcriptList';
import { ClockRefresh, onlyClockChanged } from './clockRefresh';
import type { IslandHub } from './islandHub';
import { RowView } from './rows/rowView';
import type { NativeContext } from './types';

type Built = { row: RenderRow; view: RowView };

export class NativeRowRenderer implements RowRenderer {
    private readonly built = new Map<string, Built>();
    private unsubscribeTail: (() => void) | null = null;
    private suspended = false;
    private readonly clocks = new ClockRefresh<Built>((built) => this.refresh(built), () => this.hub.commit());
    private context: NativeContext;

    constructor(private readonly hub: IslandHub, private env: TimelineRowContextValue, private source: NativeContext) {
        this.context = source;
        this.subscribeTail();
    }

    setEnvironment(env: TimelineRowContextValue, context: NativeContext): void {
        if (env === this.env && context === this.source) return;
        const previousEnv = this.env;
        const contextSame = context === this.source || onlyClockChanged(this.source, context);
        const clockChanged = contextSame && context !== this.source;
        const tailChanged = env.liveTail !== previousEnv.liveTail;
        const onlyTailFieldsChanged = contextSame
            && !tailChanged
            && env.scrollToBottom === previousEnv.scrollToBottom
            && env.turnExpansion === previousEnv.turnExpansion
            && env.onToggleTurnActivity === previousEnv.onToggleTurnActivity
            && env.shouldAnimateUserMessage === previousEnv.shouldAnimateUserMessage
            && env.onUserAnimationConsumed === previousEnv.onUserAnimationConsumed
            && env.reviewTransferDirection === previousEnv.reviewTransferDirection;
        this.env = env;
        this.source = context;
        this.context = this.effectiveContext();
        if (tailChanged) this.subscribeTail();
        if (onlyTailFieldsChanged) {
            const prevTail = previousEnv.streamingTailKey;
            const nextTail = env.streamingTailKey;
            for (const { row, view } of this.built.values()) {
                const key = row.entry.key;
                if (key === prevTail || key === nextTail) view.update(row, env, this.context);
            }
        } else {
            for (const built of this.built.values()) this.refresh(built);
        }
        if (clockChanged) this.clocks.add(this.built.values());
        this.hub.commit();
    }

    setSuspended(suspended: boolean): void {
        if (suspended === this.suspended) return;
        this.suspended = suspended;
        this.context = this.effectiveContext();
        this.clocks.add(this.built.values());
    }

    private refresh(built: Built): void {
        this.clocks.drop(built);
        built.view.update(built.row, this.env, this.context);
    }

    build(slot: RowSlotView): void {
        this.built.set(slot.key, { row: slot.row, view: new RowView(slot.node, slot.row, this.env, this.context) });
    }

    update(slot: RowSlotView): void {
        const built = this.built.get(slot.key);
        if (!built) return;
        built.row = slot.row;
        this.refresh(built);
    }

    release(slot: RowSlotView): void {
        const built = this.built.get(slot.key);
        if (!built) return;
        this.clocks.drop(built);
        built.view.dispose();
        this.built.delete(slot.key);
    }

    commit(): void {
        this.hub.commit();
    }

    dispose(): void {
        this.unsubscribeTail?.();
        this.unsubscribeTail = null;
        this.clocks.stop();
        for (const { view } of this.built.values()) view.dispose();
        this.built.clear();
        this.hub.commit();
    }

    private effectiveContext(): NativeContext {
        const { toolRows } = this.source;
        return this.suspended && toolRows ? { ...this.source, toolRows: { ...toolRows, clockPaused: true } } : this.source;
    }

    private subscribeTail(): void {
        this.unsubscribeTail?.();
        this.unsubscribeTail = this.env.liveTail.subscribe(() => {
            let changed = false;
            for (const { view } of this.built.values()) {
                if (view.refreshLive()) changed = true;
            }
            if (changed) this.hub.commit();
        });
    }
}

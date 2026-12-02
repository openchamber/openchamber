import { createElement, type ContextType, type ReactElement } from 'react';
import { LiveActivityInteractionContext } from '../../../components/liveActivityContext';
import type { IslandHandle, IslandSink } from '../islandHub';

type Interaction = NonNullable<ContextType<typeof LiveActivityInteractionContext>>;
type Entry = { element: ReactElement; handle: IslandHandle };

export class FoldIslands implements IslandSink {
    private readonly entries = new Set<Entry>();
    private readonly listeners = new Set<() => void>();

    constructor(private readonly sink: IslandSink, private interaction: Interaction) {}

    get pagesShown(): boolean {
        return this.interaction.pagesShown;
    }

    setPagesShown(pagesShown: boolean): void {
        if (this.interaction.pagesShown === pagesShown) return;
        this.interaction = { ...this.interaction, pagesShown };
        for (const entry of this.entries) entry.handle.update(this.wrap(entry.element));
        for (const listener of this.listeners) listener();
    }

    readonly subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener);
        return () => { this.listeners.delete(listener); };
    };

    private wrap(element: ReactElement): ReactElement {
        return createElement(LiveActivityInteractionContext.Provider, { value: this.interaction }, element);
    }

    mount(node: HTMLElement, element: ReactElement): IslandHandle {
        const entry = { element, handle: this.sink.mount(node, this.wrap(element)) };
        this.entries.add(entry);
        return {
            update: (next) => {
                if (entry.element === next) return;
                entry.element = next;
                entry.handle.update(this.wrap(next));
            },
            dispose: () => {
                this.entries.delete(entry);
                entry.handle.dispose();
            },
        };
    }

    requestCommit(): void {
        this.sink.requestCommit?.();
    }
}

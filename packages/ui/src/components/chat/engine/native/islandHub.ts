import type React from 'react';

export interface IslandHandle {
    update(element: React.ReactElement): void;
    dispose(): void;
}

export interface IslandSink {
    mount(node: HTMLElement, element: React.ReactElement): IslandHandle;
    requestCommit?(): void;
}

export type Island = { readonly id: number; readonly node: HTMLElement; readonly element: React.ReactElement };

export class IslandHub implements IslandSink {
    private readonly islands = new Map<number, Island>();
    private nextId = 1;
    private snapshot: readonly Island[] = [];
    private dirty = false;
    private commitRequested = false;
    private readonly listeners = new Set<() => void>();

    mount(node: HTMLElement, element: React.ReactElement): IslandHandle {
        const id = this.nextId++;
        this.islands.set(id, { id, node, element });
        this.dirty = true;
        return {
            update: (next) => {
                const current = this.islands.get(id);
                if (!current || current.element === next) return;
                this.islands.set(id, { id, node, element: next });
                this.dirty = true;
            },
            dispose: () => {
                if (this.islands.delete(id)) this.dirty = true;
            },
        };
    }

    commit(): void {
        if (!this.dirty) return;
        this.dirty = false;
        this.snapshot = [...this.islands.values()];
        for (const listener of this.listeners) listener();
    }

    requestCommit(): void {
        if (this.commitRequested) return;
        this.commitRequested = true;
        queueMicrotask(() => {
            this.commitRequested = false;
            this.commit();
        });
    }

    readonly subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener);
        return () => { this.listeners.delete(listener); };
    };

    readonly getSnapshot = (): readonly Island[] => this.snapshot;
}

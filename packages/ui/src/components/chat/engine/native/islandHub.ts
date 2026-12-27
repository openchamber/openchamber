import type React from 'react';

export interface IslandHandle {
    update(element: React.ReactElement): void;
    dispose(): void;
}

export interface IslandSink {
    mount(node: HTMLElement, element: React.ReactElement): IslandHandle;
    requestCommit?(): void;
}

export interface OverlayHandle {
    update(element: React.ReactElement): void;
    close(): void;
}

export interface OverlaySink {
    open(anchor: HTMLElement, element: React.ReactElement): OverlayHandle;
}

export type RowHolder = (anchor: HTMLElement) => () => void;

export type Island = { readonly id: number; readonly node: HTMLElement; readonly element: React.ReactElement };
export type Overlay = { readonly id: number; readonly anchor: HTMLElement; readonly element: React.ReactElement };

type OpenOverlay = Overlay & { release: () => void };

const noop = () => {};

export class IslandHub implements IslandSink, OverlaySink {
    private readonly islands = new Map<number, Island>();
    private readonly overlays = new Map<number, OpenOverlay>();
    private nextId = 1;
    private snapshot: readonly Island[] = [];
    private drawn = this.snapshot;
    private redraw: (() => void) | null = null;
    private waiting: (() => void) | null = null;
    private overlaySnapshot: readonly Overlay[] = [];
    private dirty = false;
    private commitRequested = false;
    private holdRow: RowHolder | null = null;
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

    open(anchor: HTMLElement, element: React.ReactElement): OverlayHandle {
        const id = this.nextId++;
        this.overlays.set(id, { id, anchor, element, release: this.holdRow?.(anchor) ?? noop });
        this.dirty = true;
        this.requestCommit();
        return {
            update: (next) => {
                const current = this.overlays.get(id);
                if (!current || current.element === next) return;
                this.overlays.set(id, { ...current, element: next });
                this.dirty = true;
                this.requestCommit();
            },
            close: () => {
                const current = this.overlays.get(id);
                if (!current) return;
                this.overlays.delete(id);
                current.release();
                this.dirty = true;
                this.requestCommit();
            },
        };
    }

    setRowHolder(holder: RowHolder | null): void {
        if (this.holdRow === holder) return;
        this.holdRow = holder;
        for (const [id, overlay] of this.overlays) {
            overlay.release();
            this.overlays.set(id, { ...overlay, release: holder?.(overlay.anchor) ?? noop });
        }
    }

    commit(): void {
        if (!this.dirty) return;
        this.dirty = false;
        this.snapshot = [...this.islands.values()];
        this.overlaySnapshot = [...this.overlays.values()].map(({ id, anchor, element }) => ({ id, anchor, element }));
        for (const listener of this.listeners) listener();
    }

    readonly isDrawn = (): boolean => this.drawn === this.snapshot;

    whenDrawn(run: () => void): () => void {
        if (this.isDrawn()) {
            run();
            return noop;
        }
        this.waiting = run;
        this.redraw?.();
        return () => {
            if (this.waiting === run) this.waiting = null;
        };
    }

    attachHost(redraw: () => void): () => void {
        this.redraw = redraw;
        return () => {
            if (this.redraw === redraw) this.redraw = null;
        };
    }

    markDrawn(islands: readonly Island[]): void {
        this.drawn = islands;
        queueMicrotask(() => {
            const run = this.waiting;
            if (!run || !this.isDrawn()) return;
            this.waiting = null;
            run();
        });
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

    readonly getOverlaySnapshot = (): readonly Overlay[] => this.overlaySnapshot;
}

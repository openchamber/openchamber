import { dispatchCardRoomChange } from '@/components/chat/lib/scroll/timelineScrollIntent';

interface ComposerInsets {
    readonly inset: number;
    readonly tailInset: number;
}

type ReaderRelease = () => void;

const setPx = (element: HTMLElement, property: string, px: number | null) => {
    if (px === null) {
        element.style.removeProperty(property);
        return;
    }
    const value = `${px}px`;
    if (element.style.getPropertyValue(property) !== value) element.style.setProperty(property, value);
};

const createReaderChannel = <TValue>(attribute: string, apply: (reader: HTMLElement, value: TValue | null) => void) => {
    const readers = new Map<HTMLElement, number>();
    const publishedByColumn = new WeakMap<HTMLElement, TValue>();
    const applyInside = (column: HTMLElement, value: TValue | null) => {
        for (const reader of readers.keys()) {
            if (column.contains(reader)) apply(reader, value);
        }
    };
    return {
        register(reader: HTMLElement): ReaderRelease {
            readers.set(reader, (readers.get(reader) ?? 0) + 1);
            const column = reader.closest<HTMLElement>(`[${attribute}]`);
            apply(reader, column ? publishedByColumn.get(column) ?? null : null);
            return () => {
                const uses = (readers.get(reader) ?? 1) - 1;
                if (uses > 0) readers.set(reader, uses);
                else readers.delete(reader);
            };
        },
        read(column: HTMLElement): TValue | undefined {
            return publishedByColumn.get(column);
        },
        publish(column: HTMLElement, value: TValue) {
            column.setAttribute(attribute, '');
            publishedByColumn.set(column, value);
            applyInside(column, value);
        },
        withdraw(column: HTMLElement) {
            column.removeAttribute(attribute);
            publishedByColumn.delete(column);
            applyInside(column, null);
        },
    };
};

const composerInsets = createReaderChannel<ComposerInsets>('data-composer-inset-column', (reader, insets) => {
    setPx(reader, '--chat-composer-inset', insets?.inset ?? null);
    setPx(reader, '--chat-composer-tail-inset', insets?.tailInset ?? null);
});

interface FloatingPanelClearance {
    readonly clearance: number;
    readonly tailReserve: number;
}

const floatingPanelClearance = createReaderChannel<FloatingPanelClearance>('data-floating-panel-clearance-column', (reader, value) => {
    setPx(reader, '--chat-floating-panel-clearance', value?.clearance ?? null);
    setPx(reader, '--chat-floating-panel-reserve', value?.tailReserve ?? null);
});

const activityCardRoom = createReaderChannel<number>('data-activity-card-column', (reader, room) => {
    const from = Number.parseFloat(reader.style.getPropertyValue('--chat-activity-card-room')) || 0;
    dispatchCardRoomChange(reader, { from, to: room ?? 0 });
    setPx(reader, '--chat-activity-card-room', room);
});

export const registerComposerInsetReader = (reader: HTMLElement | null): ReaderRelease | undefined => {
    if (!reader) return undefined;
    const releaseInsets = composerInsets.register(reader);
    const releaseClearance = floatingPanelClearance.register(reader);
    const releaseCardRoom = activityCardRoom.register(reader);
    return () => {
        releaseInsets();
        releaseClearance();
        releaseCardRoom();
    };
};

export const registerFloatingPanelClearanceReader = (reader: HTMLElement | null): ReaderRelease | undefined => {
    if (!reader) return undefined;
    return floatingPanelClearance.register(reader);
};

export const publishComposerInsets = (column: HTMLElement, insets: ComposerInsets): void => {
    composerInsets.publish(column, insets);
};

export const withdrawComposerInsets = (column: HTMLElement): void => {
    composerInsets.withdraw(column);
};

export const publishFloatingPanelClearance = (column: HTMLElement, value: FloatingPanelClearance): void => {
    floatingPanelClearance.publish(column, value);
};

export const readFloatingPanelTailReserve = (column: HTMLElement): number => floatingPanelClearance.read(column)?.tailReserve ?? 0;

export const withdrawFloatingPanelClearance = (column: HTMLElement): void => {
    floatingPanelClearance.withdraw(column);
};

const activityCardPublishers = new WeakMap<HTMLElement, () => void>();

export const publishActivityCardRoom = (column: HTMLElement, publisher: () => void, room: number): void => {
    activityCardPublishers.set(column, publisher);
    activityCardRoom.publish(column, room);
};

export const withdrawActivityCardRoom = (column: HTMLElement, publisher: () => void): void => {
    queueMicrotask(() => {
        if (activityCardPublishers.get(column) !== publisher) return;
        activityCardPublishers.delete(column);
        activityCardRoom.withdraw(column);
    });
};

export const readRoomAddedForCard = (column: HTMLElement | null): number => {
    const room = column ? activityCardRoom.read(column) : undefined;
    const insets = column ? composerInsets.read(column) : undefined;
    return room === undefined || !insets ? 0 : Math.max(0, room - insets.tailInset);
};

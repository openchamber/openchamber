import { create } from 'zustand';

type DraftProjectPickerRequestListener = () => void;

const requestListeners = new Set<DraftProjectPickerRequestListener>();
const useDraftProjectPickerOpenStore = create<{ open: boolean }>(() => ({ open: false }));

export function isDraftProjectPickerRequestEvent(event: Event | undefined): boolean {
    const target = event instanceof FocusEvent ? event.relatedTarget : event?.target;
    return target instanceof Element && target.closest('[data-draft-project-picker-request]') !== null;
}

export function requestDraftProjectPicker(): void {
    for (const listener of [...requestListeners]) listener();
}

export function subscribeDraftProjectPickerRequests(listener: DraftProjectPickerRequestListener): () => void {
    requestListeners.add(listener);
    return () => {
        requestListeners.delete(listener);
    };
}

export function setDraftProjectPickerOpen(open: boolean): void {
    useDraftProjectPickerOpenStore.setState({ open });
}

export function useDraftProjectPickerOpen(): boolean {
    return useDraftProjectPickerOpenStore((state) => state.open);
}

import type { TranscriptListState } from './transcriptList';

type BuildableList = { getState: () => Omit<TranscriptListState, 'data'> & { readonly data: readonly unknown[] }; ensureBuilt: (index: number) => HTMLElement | null; isBuilt: (index: number) => boolean };

export const buildInView = (list: BuildableList, headerSize: number): boolean => {
    const { data, scroll, scrollLength, positionAtIndex, sizeAtIndex } = list.getState();
    const top = scroll - headerSize;
    let low = 0;
    let high = data.length - 1;
    while (low < high) {
        const middle = (low + high) >> 1;
        if ((positionAtIndex(middle) ?? 0) + (sizeAtIndex(middle) ?? 0) <= top) low = middle + 1;
        else high = middle;
    }
    let built = false;
    for (let index = low; index < data.length && (positionAtIndex(index) ?? Infinity) < top + scrollLength; index += 1) {
        if (list.isBuilt(index)) continue;
        list.ensureBuilt(index);
        built = true;
    }
    return built;
};

import React from 'react';
import { useScreenWidthAtLeast } from '@/lib/device';
import { useUIStore } from '@/stores/useUIStore';
import type { FileEntry } from './types';

const SIDE_BY_SIDE_MIN_WIDTH = 1100;

export type DiffFileLayout = 'inline' | 'side-by-side';
export type DiffLayoutFile = Pick<FileEntry, 'path' | 'isNew'>;

export function useDiffLayout() {
    const preference = useUIStore((state) => state.diffLayoutPreference);
    const fileLayouts = useUIStore((state) => state.diffFileLayout);
    const roomy = useScreenWidthAtLeast(SIDE_BY_SIDE_MIN_WIDTH);

    const modifiedFileLayout: DiffFileLayout = preference === 'dynamic'
        ? (roomy ? 'side-by-side' : 'inline')
        : preference;
    const getLayoutForFile = React.useCallback((file: DiffLayoutFile): DiffFileLayout => (
        fileLayouts[file.path] ?? (preference === 'dynamic' && file.isNew ? 'inline' : modifiedFileLayout)
    ), [fileLayouts, modifiedFileLayout, preference]);

    return { getLayoutForFile, modifiedFileLayout };
}

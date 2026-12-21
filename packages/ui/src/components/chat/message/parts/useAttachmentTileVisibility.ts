import { useCallback, useState } from 'react';
import type { FilePart, Part } from '@/lib/opencode/model';
import { useUIStore } from '@/stores/useUIStore';
import { observeAttachmentTileVisibility } from './attachmentTileVisibility';

export function useAttachmentTileVisibility(parts: Part[]) {
    const plain = useUIStore((state) => state.userMessageRenderingMode !== 'markdown');
    const [covered, setCovered] = useState<ReadonlySet<FilePart>>(() => new Set());
    const textContainerRef = useCallback((container: HTMLDivElement | null) => {
        if (container) return observeAttachmentTileVisibility(container, parts, plain, (next) => {
            setCovered((previous) => previous.size || next.size ? next : previous);
        });
    }, [parts, plain]);
    return { textContainerRef, covered };
}

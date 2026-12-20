import React from 'react';

import type { GalleryItem } from '@/components/chat/message/imagePreviewSource';

export function useGalleryJob(open: boolean, index: number, items: readonly GalleryItem[]): React.RefObject<AbortController | null> {
    const job = React.useRef<AbortController | null>(null);
    React.useEffect(() => () => job.current?.abort(), [index, items, open]);
    return job;
}

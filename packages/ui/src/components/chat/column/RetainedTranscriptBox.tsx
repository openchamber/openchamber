import React from 'react';
import type { KeepAliveRetentionProps } from '@/components/ui/KeepAlive';
import { useKeptLayout } from '@/hooks/useKeptLayout';
import { usePreviewedSession } from '@/sync/session-select';

const SKIPPED_STYLE: React.CSSProperties = { contentVisibility: 'hidden', clipPath: 'inset(100%)' };

export function RetainedTranscriptBox({ entryKey, visible, activeKey, keys, children }: Omit<KeepAliveRetentionProps, 'newerEntries' | 'evict'>) {
    const shown = usePreviewedSession((previewedId) => {
        const nextId = activeKey === null ? null : previewedId;
        return entryKey === (nextId !== null && keys.includes(nextId) ? nextId : activeKey);
    });
    const previewed = usePreviewedSession((previewedId) => previewedId === entryKey);
    const boxRef = React.useRef<HTMLDivElement>(null);
    useKeptLayout(boxRef, !visible);
    return <div ref={boxRef} className="absolute inset-0" aria-hidden={!shown} data-previewed={previewed || undefined} style={shown ? undefined : SKIPPED_STYLE}>{children}</div>;
}

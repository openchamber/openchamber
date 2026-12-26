import type { KeepAliveRetentionProps } from '@/components/ui/KeepAlive';
import { useDesktopTranscriptRetention } from '@/hooks/useDesktopTranscriptRetention';
import { RetainedTranscriptBox } from './RetainedTranscriptBox';

export function RetainedDesktopTranscript({ entryKey, visible, activeKey, keys, newerEntries, evict, children }: KeepAliveRetentionProps) {
    const retained = useDesktopTranscriptRetention({ entryKey, visible, newerEntries, evict });
    return retained
        ? <RetainedTranscriptBox entryKey={entryKey} visible={visible} activeKey={activeKey} keys={keys} newerEntries={newerEntries}>{children}</RetainedTranscriptBox>
        : null;
}

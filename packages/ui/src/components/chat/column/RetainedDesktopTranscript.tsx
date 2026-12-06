import type { KeepAliveRetentionProps } from '@/components/ui/KeepAlive';
import { useDesktopTranscriptRetention } from '@/hooks/useDesktopTranscriptRetention';

export function RetainedDesktopTranscript({ entryKey, visible, evict, children }: KeepAliveRetentionProps) {
    return useDesktopTranscriptRetention(entryKey, visible, evict) ? children : null;
}

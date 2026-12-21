import React from 'react';

import { SessionActivityDuration } from '@/components/session/SessionActivityDuration';
import { cn } from '@/lib/utils';
import { useSessionDisplayStore } from '@/stores/useSessionDisplayStore';

export const WorkingPillTimer: React.FC<{ sessionId: string | null; className?: string }> = ({ sessionId, className }) => {
    const animated = useSessionDisplayStore((state) => state.animatedActivityIndicators);
    if (!animated || !sessionId) return null;
    return <SessionActivityDuration sessionId={sessionId} running className={cn('text-[0.75rem] leading-4 text-muted-foreground', className)} />;
};

import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { cn } from '@/lib/utils';

interface ScheduledTaskNoteProps {
  message: string;
  tone: 'warning' | 'error' | 'muted';
  dimmed: boolean;
}

export const ScheduledTaskNote: React.FC<ScheduledTaskNoteProps> = ({ message, tone, dimmed }) => (
  <div
    className={cn(
      'mt-3 flex items-start gap-2 rounded-md p-2 typography-micro text-foreground',
      tone === 'muted' && 'bg-[color-mix(in_srgb,var(--foreground)_4%,transparent)]',
      dimmed && 'opacity-60',
    )}
    style={tone === 'muted' ? undefined : {
      backgroundColor: `color-mix(in srgb, var(--status-${tone}) 8%, transparent)`,
    }}
  >
    <Icon name={tone === 'error' ? 'error-warning' : tone === 'warning' ? 'time' : 'information'} className={cn('mt-0.5 h-3.5 w-3.5 shrink-0', tone === 'muted' && 'text-muted-foreground')} style={tone === 'muted' ? undefined : { color: `var(--status-${tone})` }} />
    <span className="min-w-0 break-words">{message}</span>
  </div>
);

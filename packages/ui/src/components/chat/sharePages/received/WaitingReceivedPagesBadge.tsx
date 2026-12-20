import { cn } from '@/lib/utils';

export function WaitingReceivedPagesBadge({ count, className }: { count: number; className: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn('absolute flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-[var(--status-warning)] px-0.5 text-[0.5625rem] font-medium leading-none text-[var(--status-warning-foreground)] tabular-nums', className)}
    >
      {count > 99 ? '99+' : count}
    </span>
  );
}

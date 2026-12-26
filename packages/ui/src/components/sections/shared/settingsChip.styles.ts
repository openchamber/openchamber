import { cn } from '@/lib/utils';

export const settingsChipClassName = (selected: boolean, selectedClassName?: string): string => cn(
  selected
    ? selectedClassName
      ?? 'oc-raised bg-[var(--surface-background)] text-foreground dark:bg-[var(--surface-elevated)]'
    : null,
);

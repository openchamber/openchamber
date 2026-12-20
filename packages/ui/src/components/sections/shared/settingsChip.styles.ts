import { cn } from '@/lib/utils';

export const settingsChipClassName = (selected: boolean, selectedClassName?: string): string => cn(
  'rounded-md !font-normal',
  selected
    ? selectedClassName
      ?? 'oc-raised bg-[var(--surface-background)] text-foreground hover:bg-[var(--surface-background)] dark:bg-[var(--surface-elevated)] dark:hover:bg-[var(--surface-elevated)]'
    : 'text-muted-foreground hover:bg-transparent hover:text-foreground',
);

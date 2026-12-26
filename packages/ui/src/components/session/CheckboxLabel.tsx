import React from 'react';
import { Checkbox } from '@/components/ui/checkbox';
import { cn } from '@/lib/utils';

export function CheckboxLabel({ checked, onChange, disabled = false, ariaLabel, className, children }: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
  children: string;
}) {
  return (
    <label className={cn(
      'inline-flex min-w-0 items-center gap-2 typography-ui-label text-muted-foreground transition-colors',
      disabled ? 'cursor-not-allowed' : 'cursor-pointer hover:text-foreground',
      className,
    )}>
      <Checkbox checked={checked} onChange={onChange} disabled={disabled} ariaLabel={ariaLabel ?? children} />
      <span className={cn('min-w-0', disabled && 'opacity-50')}>{children}</span>
    </label>
  );
}

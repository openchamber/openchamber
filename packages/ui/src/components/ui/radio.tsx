import React from 'react';
import { cn } from '@/lib/utils';

interface RadioProps {
  checked: boolean;
  onChange: () => void;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
  iconClassName?: string;
  deselectable?: boolean;
}

export const Radio = React.memo<RadioProps>(function Radio({
  checked,
  onChange,
  disabled = false,
  ariaLabel,
  className,
  iconClassName,
  deselectable = false,
}) {
  const fires = !disabled && (deselectable || !checked);
  const handleClick = React.useCallback(
    (event: React.MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (fires) onChange();
    },
    [fires, onChange]
  );

  const handleKeyDown = React.useCallback(
    (event: React.KeyboardEvent) => {
      if (event.key === ' ' || event.key === 'Enter') {
        event.preventDefault();
        if (fires) onChange();
      }
    },
    [fires, onChange]
  );

  return (
    <button
      type="button"
      role={deselectable ? undefined : 'radio'}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
      disabled={disabled}
      aria-checked={deselectable ? undefined : checked}
      aria-pressed={deselectable ? checked : undefined}
      aria-label={ariaLabel}
      className={cn(
        'oc-choice-radio group/radio relative flex size-3.5 min-h-3.5 min-w-3.5 shrink-0 self-center items-center justify-center rounded-full outline-none',
        '[--choice-border:color-mix(in_srgb,var(--foreground)_40%,var(--interactive-border))]',
        'transition-[background-color,box-shadow] duration-200 ease-out',
        checked
          ? 'bg-transparent shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--foreground)_60%,var(--interactive-border))] hover:bg-[var(--interactive-hover)]'
          : 'bg-[var(--surface-muted)] shadow-[inset_0_0_0_1px_var(--choice-border)] hover:bg-[var(--interactive-hover)]',
        'focus-visible:ring-2 focus-visible:ring-[var(--interactive-focus-ring)] focus-visible:ring-offset-1 focus-visible:ring-offset-background',
        'disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          'block size-1.5 rounded-full bg-foreground',
          !checked && 'opacity-0',
          iconClassName,
        )}
      />
    </button>
  );
});

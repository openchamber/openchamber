import React from 'react';
import { cn } from '@/lib/utils';
import './control-states.css';

interface RadioProps {
  checked: boolean;
  onChange: () => void;
  disabled?: boolean;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  ariaDescribedBy?: string;
  className?: string;
  deselectable?: boolean;
}

const radioStyle = (checked: boolean, className?: string) => cn(
  'oc-choice-radio oc-control-choice oc-control-ink oc-control-focus oc-control-focus-outside oc-control-touch group/radio relative flex size-3.5 min-h-3.5 min-w-3.5 shrink-0 self-center items-center justify-center rounded-full outline-none',
  '[--choice-border:color-mix(in_srgb,var(--foreground)_40%,var(--interactive-border))]',
  'transition-[background-color,box-shadow] duration-150 ease-out motion-reduce:transition-none',
  checked
    ? 'bg-[var(--oc-control-solid)] enabled:hover:bg-[color-mix(in_srgb,var(--oc-control-solid)_90%,var(--oc-control-ink))]'
    : 'bg-transparent shadow-[inset_0_0_0_1px_var(--choice-border)] enabled:hover:shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--foreground)_65%,var(--interactive-border))]',
  'disabled:cursor-not-allowed disabled:opacity-50',
  className,
);

const RadioDot = ({ checked }: { checked: boolean }) => (
  <span aria-hidden className={cn('oc-control-knob block size-1.5 rounded-full bg-[var(--oc-control-ink)]', !checked && 'opacity-0')} />
);

export const RadioMark = ({ checked }: { checked: boolean }) => (
  <span aria-hidden data-checked={checked || undefined} className={radioStyle(checked)}>
    <RadioDot checked={checked} />
  </span>
);

export const Radio = React.memo<RadioProps>(function Radio({
  checked,
  onChange,
  disabled = false,
  ariaLabel,
  ariaLabelledBy,
  ariaDescribedBy,
  className,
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
      aria-labelledby={ariaLabelledBy}
      aria-describedby={ariaDescribedBy}
      className={radioStyle(checked, className)}
    >
      <RadioDot checked={checked} />
    </button>
  );
});

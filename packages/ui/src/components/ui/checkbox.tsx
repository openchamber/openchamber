import * as React from 'react';
import { Checkbox as BaseCheckbox } from '@base-ui/react/checkbox';
import { cn } from '@/lib/utils';
import { Icon } from "@/components/icon/Icon";
import './control-states.css';

interface CheckboxProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  indeterminate?: boolean;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  ariaDescribedBy?: string;
  className?: string;
  iconClassName?: string;
}

export const Checkbox = React.memo<CheckboxProps>(function Checkbox({
  checked,
  onChange,
  disabled = false,
  indeterminate,
  ariaLabel,
  ariaLabelledBy,
  ariaDescribedBy,
  className,
  iconClassName,
}) {
  const boxSize = 'size-3.5 min-h-3.5 min-w-3.5';
  const iconSize = 'size-2.5 min-h-2.5 min-w-2.5';
  const isOn = checked || indeterminate;
  return (
    <span className="contents" onClick={(event) => event.stopPropagation()}>
      <BaseCheckbox.Root
        checked={checked}
        onCheckedChange={(next) => onChange(Boolean(next))}
        disabled={disabled}
        indeterminate={indeterminate}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-describedby={ariaDescribedBy}
        className={cn(
          'oc-control-choice oc-control-ink oc-control-focus oc-control-focus-outside oc-control-touch group/checkbox relative flex shrink-0 self-center items-center justify-center rounded-[calc(4px*var(--oc-corners,1))] border outline-none',
          boxSize,
          '[--choice-border:color-mix(in_srgb,var(--foreground)_40%,var(--interactive-border))]',
          'transition-[background-color,border-color,box-shadow] duration-150 ease-out motion-reduce:transition-none',
          isOn
            ? 'border-transparent bg-[var(--oc-control-solid)] text-[var(--oc-control-ink)] not-data-[disabled]:hover:bg-[color-mix(in_srgb,var(--oc-control-solid)_90%,var(--oc-control-ink))]'
            : 'border-[var(--choice-border)] bg-transparent not-data-[disabled]:hover:border-[color-mix(in_srgb,var(--foreground)_65%,var(--interactive-border))]',
          'data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50',
          className,
        )}
      >
        <BaseCheckbox.Indicator
          keepMounted
          className={cn(
            'flex items-center justify-center text-current',
            'data-[unchecked]:hidden',
            iconClassName,
          )}
        >
          {indeterminate ? (
            <Icon name="subtract" className={iconSize} />
          ) : (
            <Icon name="check" className={iconSize} />
          )}
        </BaseCheckbox.Indicator>
      </BaseCheckbox.Root>
    </span>
  );
});

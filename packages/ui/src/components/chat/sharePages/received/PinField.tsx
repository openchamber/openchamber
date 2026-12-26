import React from 'react';
import { useI18n } from '@/lib/i18n';
import { pinFromPaste } from '@/lib/received-pages/link';
import { cn } from '@/lib/utils';

const LENGTH = 6;

export function PinField({ onComplete, disabled, invalid, autoFocus, describedBy, resetKey }: {
  onComplete: (pin: string) => void;
  disabled: boolean;
  invalid: boolean;
  autoFocus: boolean;
  describedBy: string;
  resetKey: number;
}) {
  const { t } = useI18n();
  const [digits, setDigits] = React.useState('');
  const [selection, setSelection] = React.useState({ start: 0, end: 0 });
  const input = React.useRef<HTMLInputElement>(null);
  React.useLayoutEffect(() => {
    setDigits('');
    setSelection({ start: 0, end: 0 });
    if (autoFocus || resetKey > 0) input.current?.focus({ preventScroll: true });
  }, [autoFocus, resetKey]);

  const syncSelection = (field: HTMLInputElement) => {
    setSelection({ start: field.selectionStart ?? 0, end: field.selectionEnd ?? 0 });
  };

  const fill = (field: HTMLInputElement) => {
    if (disabled) return;
    const pin = field.value.replace(/\D/g, '').slice(0, LENGTH);
    if (field.value !== pin) field.value = pin;
    syncSelection(field);
    setDigits(pin);
    if (pin.length === LENGTH) onComplete(pin);
  };

  return (
    <div dir="ltr" className="group/pin relative grid h-9 w-56 max-w-full grid-cols-6 gap-1.5 [container-type:inline-size]">
      {Array.from({ length: LENGTH }, (_, index) => {
        const active = !disabled && selection.start === index;
        const selected = index >= selection.start && index < selection.end;
        return (
          <span
            key={index}
            aria-hidden
            data-invalid={invalid && !digits ? '' : undefined}
            className={cn(
              'oc-raised oc-field flex select-none items-center justify-center rounded-md bg-surface-elevated font-mono text-base text-foreground',
              active && 'group-focus-within/pin:[--oc-raised-edge-width:1px] group-focus-within/pin:[--oc-raised-edge:color-mix(in_srgb,var(--foreground)_45%,transparent)]',
              selected && 'group-focus-within/pin:bg-interactive-selection group-focus-within/pin:text-interactive-selection-foreground',
            )}
          >
            {digits[index]}
            {active && !digits[index] ? <span className="hidden h-4 w-px bg-[var(--primary-base)] group-focus-within/pin:block" /> : null}
          </span>
        );
      })}
      <input
        ref={input}
        dir="ltr"
        inputMode="numeric"
        autoComplete="one-time-code"
        aria-label={t('chat.sharedPage.pin.label')}
        aria-invalid={invalid && !digits}
        aria-describedby={describedBy}
        value={digits}
        readOnly={disabled}
        className="absolute inset-0 size-full cursor-text font-mono text-base tracking-[calc((100cqw+0.375rem)/6-1ch)] opacity-0"
        onSelect={(event) => syncSelection(event.currentTarget)}
        onClick={(event) => {
          const field = event.currentTarget;
          if (event.detail !== 1 || event.shiftKey || field.selectionStart !== field.selectionEnd) return;
          const bounds = field.getBoundingClientRect();
          const index = Math.floor((event.clientX - bounds.left) * LENGTH / bounds.width);
          field.setSelectionRange(index, index + 1);
          syncSelection(field);
        }}
        onChange={(event) => fill(event.currentTarget)}
        onPaste={(event) => {
          event.preventDefault();
          event.stopPropagation();
          if (disabled) return;
          const field = event.currentTarget;
          const text = event.clipboardData.getData('text').trim();
          const pin = pinFromPaste(text);
          if (pin) field.value = pin;
          else if (/^\d{1,5}$/.test(text)) {
            field.setRangeText(text, field.selectionStart ?? 0, field.selectionEnd ?? 0, 'end');
          } else return;
          fill(field);
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return;
          event.preventDefault();
          event.stopPropagation();
        }}
      />
    </div>
  );
}

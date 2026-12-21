import React from 'react';
import { useI18n } from '@/lib/i18n';
import { pinFromPaste } from '@/lib/received-pages/link';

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
  const input = React.useRef<HTMLInputElement>(null);
  React.useLayoutEffect(() => {
    setDigits('');
    if (autoFocus || resetKey > 0) input.current?.focus({ preventScroll: true });
  }, [autoFocus, resetKey]);

  const fill = (value: string) => {
    if (disabled) return;
    const pin = value.replace(/\D/g, '').slice(0, 6);
    setDigits(pin);
    if (pin.length === 6) onComplete(pin);
  };

  return (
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
      className="oc-raised oc-field h-9 w-full max-w-52 rounded-md bg-surface-elevated ps-[0.55em] text-center font-mono text-base tracking-[0.55em] text-foreground outline-none"
      onChange={(event) => fill(event.currentTarget.value)}
      onPaste={(event) => {
        event.preventDefault();
        event.stopPropagation();
        const text = event.clipboardData.getData('text');
        const pin = pinFromPaste(text);
        if (pin) fill(pin);
        else if (/^\d{1,5}$/.test(text.trim())) {
          const { selectionStart, selectionEnd } = event.currentTarget;
          fill(digits.slice(0, selectionStart ?? 0) + text.trim() + digits.slice(selectionEnd ?? 0));
        }
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        event.stopPropagation();
      }}
    />
  );
}

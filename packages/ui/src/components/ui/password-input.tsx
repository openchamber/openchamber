import * as React from 'react';
import { Icon } from '@/components/icon/Icon';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { Button } from './button';
import { Input } from './input';

type PasswordInputProps = Omit<React.ComponentProps<typeof Input>, 'type'> & {
  wrapperClassName?: string;
  maskOnly?: boolean;
};

export function PasswordInput({ wrapperClassName, className, maskOnly, disabled, ...props }: PasswordInputProps) {
  const { t } = useI18n();
  const [shown, setShown] = React.useState(false);
  const label = t(shown ? 'sessionAuth.password.hide' : 'sessionAuth.password.show');

  if (shown && (disabled || maskOnly)) setShown(false);

  return (
    <div
      className={cn('relative min-w-0 w-full', wrapperClassName)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setShown(false);
      }}
    >
      <Input
        {...props}
        disabled={disabled}
        type={shown ? 'text' : 'password'}
        className={cn(className, '[&::-ms-reveal]:hidden', !maskOnly && 'pe-10')}
      />
      {!maskOnly && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="absolute inset-e-0 top-1/2 h-full w-9 -translate-y-1/2 text-muted-foreground"
          aria-label={label}
          title={label}
          disabled={disabled}
          onPointerDown={(event) => {
            event.preventDefault();
            event.currentTarget.parentElement?.querySelector('input')?.focus({ preventScroll: true });
          }}
          onClick={() => setShown((current) => !current)}
        >
          <Icon name={shown ? 'eye-off' : 'eye'} className="size-4" />
        </Button>
      )}
    </div>
  );
}

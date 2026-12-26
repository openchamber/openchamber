import type { Ref } from 'react';
import { PasswordInput } from '@/components/ui/password-input';
import type { DesktopSshInstance } from '@/lib/desktopSsh';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

type UiPassword = NonNullable<DesktopSshInstance['auth']['openchamberPassword']>;

interface RemoteUiPasswordInputProps {
  ref: Ref<HTMLInputElement>;
  password?: UiPassword;
  missing: boolean;
  maskOnly: boolean;
  autoFocus: boolean;
  onChange: (password: UiPassword) => void;
}

export function RemoteUiPasswordInput({ ref, password, missing, maskOnly, autoFocus, onChange }: RemoteUiPasswordInputProps) {
  const { t } = useI18n();
  return (
    <PasswordInput
      ref={ref}
      wrapperClassName="md:max-w-sm"
      className={cn(missing && 'border-[var(--status-error)]')}
      inputSize="compact"
      aria-invalid={missing}
      maskOnly={maskOnly}
      autoFocus={autoFocus}
      value={password?.value || ''}
      onChange={({ target: { value } }) => onChange({
        enabled: value.trim().length > 0,
        value,
        store: password?.store || 'never',
      })}
      placeholder={t('settings.remoteInstances.page.field.uiPasswordPlaceholder')}
    />
  );
}

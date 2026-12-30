import React from 'react';
import { Input } from '@/components/ui/input';
import {
  SettingsSection,
  SETTINGS_FIELD_LABEL_CLASS,
} from '@/components/sections/shared/SettingsSection';
import { SettingsInfoHint } from '@/components/sections/shared/SettingsInfoHint';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { DesktopSshInstance } from '@/lib/desktopSsh';

type RemoteAuthKey = 'sshPassword' | 'openchamberPassword' | 'openchamberServerPassword';

const HintLabel: React.FC<{ label: string; hint: React.ReactNode }> = ({ label, hint }) => (
  <span className={`inline-flex items-center gap-1 ${SETTINGS_FIELD_LABEL_CLASS}`}>
    <span>{label}</span>
    <SettingsInfoHint contentClassName="max-w-xs">{hint}</SettingsInfoHint>
  </span>
);

interface RemoteInstanceAuthSectionProps {
  auth: DesktopSshInstance['auth'];
  isManagedMode: boolean;
  remoteLanExposed: boolean;
  uiPasswordMissing: boolean;
  uiPasswordRef: React.RefObject<HTMLInputElement | null>;
  onChange: (auth: DesktopSshInstance['auth']) => void;
}

export const RemoteInstanceAuthSection: React.FC<RemoteInstanceAuthSectionProps> = ({
  auth,
  isManagedMode,
  remoteLanExposed,
  uiPasswordMissing,
  uiPasswordRef,
  onChange,
}) => {
  const { t } = useI18n();

  const updateSecret = (key: RemoteAuthKey, value: string) => {
    onChange({
      ...auth,
      [key]: {
        enabled: value.trim().length > 0,
        value,
        store: auth[key]?.store || 'never',
      },
    });
  };

  return (
    <SettingsSection
      title={t('settings.remoteInstances.page.section.authentication')}
      info={t('settings.remoteInstances.page.section.authenticationDescription')}
      contentClassName="space-y-3"
    >
      <div className="flex flex-col gap-1.5 py-1.5 md:flex-row md:items-center md:gap-8">
        <div className="w-56 shrink-0">
          <HintLabel
            label={t('settings.remoteInstances.page.field.sshPasswordOptional')}
            hint={t('settings.remoteInstances.page.field.sshPasswordHint')}
          />
        </div>
        <Input
          className="md:max-w-sm"
          inputSize="compact"
          type="password"
          value={auth.sshPassword?.value || ''}
          onChange={(event) => updateSecret('sshPassword', event.target.value)}
          placeholder={t('settings.remoteInstances.page.field.sshPasswordPlaceholder')}
        />
      </div>

      <div className="flex flex-col gap-1.5 py-1.5 md:flex-row md:items-center md:gap-8">
        <div className="w-56 shrink-0">
          <HintLabel
            label={remoteLanExposed
              ? t('settings.remoteInstances.page.field.uiPasswordRequired')
              : t('settings.remoteInstances.page.field.uiPasswordOptional')}
            hint={isManagedMode
              ? t('settings.remoteInstances.page.field.uiPasswordHintManaged')
              : t('settings.remoteInstances.page.field.uiPasswordHintExternal')}
          />
        </div>
        <Input
          className={cn('h-7 md:max-w-sm', uiPasswordMissing && 'border-[var(--status-error)]')}
          type="password"
          ref={uiPasswordRef}
          aria-invalid={uiPasswordMissing}
          value={auth.openchamberPassword?.value || ''}
          onChange={(event) => updateSecret('openchamberPassword', event.target.value)}
          placeholder={t('settings.remoteInstances.page.field.uiPasswordPlaceholder')}
        />
      </div>
      {uiPasswordMissing ? (
        <p className="typography-micro text-[var(--status-error)] md:ps-[16rem]">
          {t('settings.remoteInstances.page.field.uiPasswordMissingForLan')}
        </p>
      ) : null}

      {isManagedMode ? (
        <div className="flex flex-col gap-1.5 py-1.5 md:flex-row md:items-center md:gap-8">
          <div className="w-56 shrink-0">
            <HintLabel
              label={t('settings.remoteInstances.page.field.serverUiPasswordOptional')}
              hint={t('settings.remoteInstances.page.field.serverUiPasswordHint')}
            />
          </div>
          <Input
            className="h-7 md:max-w-sm"
            type="password"
            value={auth.openchamberServerPassword?.value || ''}
            onChange={(event) => updateSecret('openchamberServerPassword', event.target.value)}
            placeholder={t('settings.remoteInstances.page.field.serverUiPasswordPlaceholder')}
          />
        </div>
      ) : null}
    </SettingsSection>
  );
};

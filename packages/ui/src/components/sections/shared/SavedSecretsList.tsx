import React from 'react';
import { SETTINGS_FIELD_LABEL_CLASS } from '@/components/sections/shared/SettingsSection';
import { SettingsInfoHint } from '@/components/sections/shared/SettingsInfoHint';
import { EnvironmentVariablesEditor } from '@/components/sections/shared/EnvironmentVariablesEditor';
import type { SecretRoute } from '@/lib/environmentApi';
import { useI18n } from '@/lib/i18n';
import { subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { getRuntimeUrlResolver } from '@/lib/runtime-url';

export function SavedSecretsList({ names, disabled, canSave, secretRoute, onSet, onRemove }: {
  names: string[] | null;
  disabled: boolean;
  canSave: boolean | undefined;
  secretRoute: SecretRoute | null;
  onSet: (name: string, value: string, entry: 'add' | 'replace') => Promise<boolean>;
  onRemove: (name: string) => Promise<boolean>;
}) {
  const { t } = useI18n();
  React.useSyncExternalStore(subscribeRuntimeEndpointChanged, getRuntimeUrlResolver, getRuntimeUrlResolver);
  const answered = secretRoute !== null && secretRoute();
  const refusal = !answered || canSave === true ? undefined
    : t(canSave === false ? 'settings.environment.secrets.insecureNote' : 'settings.environment.secrets.olderServerNote');
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5">
        <span className={SETTINGS_FIELD_LABEL_CLASS}>{t('settings.environment.secrets.label')}</span>
        <SettingsInfoHint>{t('settings.environment.secrets.info')}</SettingsInfoHint>
      </div>
      <EnvironmentVariablesEditor
        key={refusal === undefined ? 'allowed' : 'refused'}
        kind="secret"
        names={names}
        disabled={disabled}
        valueEntryPending={!answered}
        valueEntryNote={refusal}
        onSet={onSet}
        onRemove={onRemove}
      />
    </div>
  );
}

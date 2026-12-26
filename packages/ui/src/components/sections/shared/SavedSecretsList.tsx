import React from 'react';
import { SETTINGS_FIELD_LABEL_CLASS } from '@/components/sections/shared/SettingsSection';
import { SettingsInfoHint } from '@/components/sections/shared/SettingsInfoHint';
import { EnvironmentVariablesEditor } from '@/components/sections/shared/EnvironmentVariablesEditor';
import type { SecretRoute } from '@/lib/environmentApi';
import type { SideRelay } from '@/lib/relay/side-relay';
import { useI18n } from '@/lib/i18n';
import { subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { getRuntimeUrlResolver } from '@/lib/runtime-url';

export function SavedSecretsList({ names, disabled, canSave, secretRoute, sideRelay, onSet, onRemove }: {
  names: string[] | null;
  disabled: boolean;
  canSave: boolean | undefined;
  secretRoute: SecretRoute | null;
  sideRelay: SideRelay | null;
  onSet: (name: string, value: string, entry: 'add' | 'replace') => Promise<boolean>;
  onRemove: (name: string) => Promise<boolean>;
}) {
  const { t } = useI18n();
  React.useSyncExternalStore(subscribeRuntimeEndpointChanged, getRuntimeUrlResolver, getRuntimeUrlResolver);
  const answered = secretRoute !== null && secretRoute() && sideRelay?.kind !== 'unknown';
  const refusal = !answered || canSave === true || (canSave === false && sideRelay?.kind === 'relay') ? undefined
    : t(canSave === undefined ? 'settings.environment.secrets.olderServerNote'
      : sideRelay?.kind === 'none' ? 'secrets.noRelay.note' : 'settings.environment.secrets.insecureNote');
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

import React from 'react';
import { ModelSelector } from '@/components/sections/agents/ModelSelector';
import { SettingsFieldRow } from '@/components/sections/shared/SettingsSection';
import { useSessionTitleModel } from '@/hooks/useSessionTitleModel';
import { useI18n } from '@/lib/i18n';
import { parseModelIdentifier } from '@/lib/modelIdentifier';

interface SessionTitleModelFieldProps {
  allowedProviderIds: string[];
}

export const SessionTitleModelField: React.FC<SessionTitleModelFieldProps> = ({ allowedProviderIds }) => {
  const { t } = useI18n();
  const { model, variant, loading, renameOnly, setModel, setVariant } = useSessionTitleModel();
  const parsed = parseModelIdentifier(model);

  return (
    <SettingsFieldRow
      settingsItem="sessions.title-model"
      label={t('settings.openchamber.defaults.titleModel.title')}
      info={t('settings.openchamber.defaults.titleModel.description')}
      description={renameOnly ? t('settings.openchamber.defaults.titleModel.renameOnly') : undefined}
    >
      <ModelSelector
        providerId={parsed?.providerId ?? ''}
        modelId={parsed?.modelId ?? ''}
        onChange={(providerId, modelId) => setModel(providerId && modelId ? `${providerId}/${modelId}` : undefined)}
        variant={variant}
        onVariantChange={setVariant}
        allowedProviderIds={allowedProviderIds}
        placeholder={t('settings.openchamber.defaults.titleModel.default')}
        disabled={loading}
      />
    </SettingsFieldRow>
  );
};

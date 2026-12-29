import React from 'react';
import { BusyButton } from '@/components/sections/BusyButton';
import { SETTINGS_HELPER_CLASS } from '@/components/sections/shared/SettingsSection';
import type { useProviderModelVisibility } from '@/hooks/useProviderModelVisibility';
import { useI18n } from '@/lib/i18n';

type Visibility = ReturnType<typeof useProviderModelVisibility>;

export const ProviderModelVisibilityActions: React.FC<{
  providerId: string;
  models: ReadonlyArray<{ id?: string }>;
  visibility: Visibility;
}> = ({ providerId, models, visibility }) => {
  const { t } = useI18n();
  return (
    <div className="flex items-center gap-1">
      <BusyButton
        variant="outline"
        size="sm"
        onClick={() => {
          const allIds = models
            .map((model) => (typeof model?.id === 'string' ? model.id : ''))
            .filter((id) => id.length > 0);
          void visibility.set(providerId, allIds, 'replace');
        }}
        busy={visibility.saving}
      >
        {t('settings.providers.page.actions.hideAll')}
      </BusyButton>
      <BusyButton
        variant="outline"
        size="sm"
        onClick={() => void visibility.set(providerId, [], 'replace')}
        busy={visibility.saving}
      >
        {t('settings.providers.page.actions.showAll')}
      </BusyButton>
    </div>
  );
};

export const ProviderModelVisibilityNotes: React.FC<{ canHide: boolean; saveFailed: boolean }> = ({ canHide, saveFailed }) => {
  const { t } = useI18n();
  return (
    <>
      {canHide ? <p className={`mb-2 ${SETTINGS_HELPER_CLASS}`}>{t('settings.providers.page.models.hideScope')}</p> : null}
      {saveFailed ? <p role="alert" className={SETTINGS_HELPER_CLASS}>{t('settings.common.status.saveFailed')}</p> : null}
    </>
  );
};

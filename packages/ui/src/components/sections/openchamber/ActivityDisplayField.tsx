import React from 'react';
import { SettingsChipGroup, SettingsFieldRow } from '@/components/sections/shared/SettingsSection';
import type { ActivityDisplay } from '@/lib/activityDisplay';
import { useI18n } from '@/lib/i18n';
import { useUIStore } from '@/stores/useUIStore';

export const ActivityDisplayField: React.FC = () => {
  const { t } = useI18n();
  const display = useUIStore((state) => state.activityDisplay);
  const setDisplay = useUIStore((state) => state.setActivityDisplay);

  return (
    <SettingsFieldRow
      label={t('settings.openchamber.visual.field.activityDisplay')}
      info={t('settings.openchamber.visual.field.activityDisplayInfo')}
      settingsItem="chat.activity-display"
    >
      <SettingsChipGroup<ActivityDisplay>
        value={display}
        options={[
          { value: 'compact', label: t('settings.openchamber.visual.option.activityDisplay.compact.label') },
          { value: 'notes', label: t('settings.openchamber.visual.option.activityDisplay.notes.label') },
          { value: 'expanded', label: t('settings.openchamber.visual.option.activityDisplay.expanded.label') },
        ]}
        onChange={setDisplay}
        aria-label={t('settings.openchamber.visual.field.activityDisplay')}
      />
    </SettingsFieldRow>
  );
};

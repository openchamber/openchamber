import React from 'react';
import { SettingsCheckboxRow } from '@/components/sections/shared/SettingsSection';
import { useI18n } from '@/lib/i18n';
import { MCP_APPS_SETTING, useExperimentalFlagSetting } from '@/hooks/useExperimentalFlagSetting';

export const McpAppsCheckbox: React.FC = () => {
  const { t } = useI18n();
  const { enabled, save } = useExperimentalFlagSetting(MCP_APPS_SETTING, () => undefined);

  return (
    <SettingsCheckboxRow
      settingsItem="mcp.apps"
      checked={enabled ?? false}
      disabled={enabled === null}
      onChange={(checked) => {
        void save(checked);
      }}
      label={t('settings.mcp.grid.mcpApps')}
      info={t('settings.mcp.grid.mcpAppsInfo')}
    />
  );
};

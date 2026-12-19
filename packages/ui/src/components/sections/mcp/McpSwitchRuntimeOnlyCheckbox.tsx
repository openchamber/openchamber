import React from 'react';
import { SettingsCheckboxRow } from '@/components/sections/shared/SettingsSection';
import { useI18n } from '@/lib/i18n';
import { updateDesktopSettings } from '@/lib/persistence';
import { selectMcpSwitchRuntimeOnly, useMcpSwitchModeStore, writeMcpSwitchRuntimeOnly } from '@/stores/useMcpSwitchModeStore';

export const McpSwitchRuntimeOnlyCheckbox: React.FC = () => {
  const { t } = useI18n();
  const checked = useMcpSwitchModeStore(selectMcpSwitchRuntimeOnly);

  return (
    <SettingsCheckboxRow
      settingsItem="mcp.switchRuntimeOnly"
      checked={checked}
      onChange={(next) => {
        writeMcpSwitchRuntimeOnly(next);
        void updateDesktopSettings({ mcpSwitchRuntimeOnly: next });
      }}
      label={t('settings.mcp.grid.switchRuntimeOnly')}
      description={t('settings.mcp.grid.switchRuntimeOnlyScope')}
      info={t('settings.mcp.grid.switchRuntimeOnlyInfo')}
    />
  );
};

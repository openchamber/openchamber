import type { ReactNode } from 'react';
import { getElectronRuntime } from '@/lib/desktopRuntime';
import { useI18n } from '@/lib/i18n';
import { reportSettingsSaveState, updateDesktopSettings } from '@/lib/persistence';
import type { DesktopWindowControlsPosition, DesktopWindowControlsStyle } from '@/lib/desktop';
import { useUIStore } from '@/stores/useUIStore';
import { useWindowTransparency } from '@/lib/windowTransparency';
import { SettingsCheckboxRow, SettingsChipGroup, SettingsSection, SettingsStackedField, SettingsTwoColumn, SETTINGS_FIELDS_STACK_CLASS } from '../shared/SettingsSection';

export function WindowControls({ inlineHint }: { inlineHint: boolean }) {
  const { t } = useI18n();
  const position = useUIStore(state => state.desktopWindowControlsPosition);
  const style = useUIStore(state => state.desktopWindowControlsStyle);
  return (
    <SettingsTwoColumn>
      <SettingsStackedField
        label={t('settings.openchamber.desktopNetwork.field.windowControlsPosition')}
        info={inlineHint ? t('settings.openchamber.desktopNetwork.field.windowControlsPositionDescription') : undefined}
        settingsItem="sessions.desktop-window-controls-position"
      >
        <SettingsChipGroup<DesktopWindowControlsPosition>
          value={position}
          options={[
            { value: 'left', label: t('settings.openchamber.desktopNetwork.option.windowControlsLeft') },
            { value: 'right', label: t('settings.openchamber.desktopNetwork.option.windowControlsRight') },
          ]}
          onChange={value => {
            useUIStore.getState().setDesktopWindowControlsPosition(value);
            void updateDesktopSettings({ desktopWindowControlsPosition: value });
          }}
          aria-label={t('settings.openchamber.desktopNetwork.field.windowControlsPositionAria')}
        />
      </SettingsStackedField>
      <SettingsStackedField
        label={t('settings.openchamber.desktopNetwork.field.windowControlsStyle')}
        settingsItem="sessions.desktop-window-controls-style"
      >
        <SettingsChipGroup<DesktopWindowControlsStyle>
          value={style}
          options={[
            { value: 'classic', label: t('settings.openchamber.desktopNetwork.option.windowControlsClassic') },
            { value: 'traffic-lights', label: t('settings.openchamber.desktopNetwork.option.windowControlsTrafficLights') },
          ]}
          onChange={value => {
            useUIStore.getState().setDesktopWindowControlsStyle(value);
            void updateDesktopSettings({ desktopWindowControlsStyle: value });
          }}
          aria-label={t('settings.openchamber.desktopNetwork.field.windowControlsStyleAria')}
        />
      </SettingsStackedField>
    </SettingsTwoColumn>
  );
}

export function WindowAppearanceSettings({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const enabled = useWindowTransparency();
  const setEnabled = async (value: boolean) => {
    reportSettingsSaveState('saving');
    try {
      const saved = await getElectronRuntime()?.setWindowTransparency?.(value);
      reportSettingsSaveState(saved === value ? 'saved' : 'error');
    } catch {
      reportSettingsSaveState('error');
    }
  };
  return (
    <SettingsSection
      title={t('settings.openchamber.visual.section.window')}
      settingsItem="appearance.window"
      contentClassName={SETTINGS_FIELDS_STACK_CLASS}
    >
      {children}
      <SettingsCheckboxRow
        checked={enabled}
        onChange={setEnabled}
        label={t('settings.openchamber.visual.field.windowTransparency')}
        settingsItem="appearance.window-transparency"
      />
    </SettingsSection>
  );
}

import { useKeybind } from '@/hooks/useKeybind';
import { useI18n } from '@/lib/i18n';
import { formatShortcutForDisplay, getEffectiveShortcutCombo } from '@/lib/shortcuts';
import { useUIStore } from '@/stores/useUIStore';

export function useWorkStatusToggle(available: boolean) {
  const { t } = useI18n();
  const enabled = useUIStore((state) => state.workStatusPanelEnabled);
  const fits = useUIStore((state) => state.workStatusPanelFits);
  const overlayOpen = useUIStore((state) => state.workStatusOverlayOpen);
  const overrides = useUIStore((state) => state.shortcutOverrides);
  const active = enabled && (fits || overlayOpen);
  const label = active
    ? t('header.workStatusPanel.hide')
    : t(fits ? 'header.workStatusPanel.show' : 'header.workStatusPanel.showOverlay');
  const shortcut = formatShortcutForDisplay(getEffectiveShortcutCombo('toggle_work_status', overrides), '');

  const toggle = () => {
    const ui = useUIStore.getState();
    if (fits) {
      ui.setWorkStatusPanelEnabled(!enabled);
      return;
    }
    if (!enabled) ui.setWorkStatusPanelEnabled(true);
    ui.setWorkStatusOverlayOpen(!active);
  };

  useKeybind('toggle_work_status', () => {
    if (!available) return false;
    toggle();
  });

  return { active, label, shortcut, toggle };
}

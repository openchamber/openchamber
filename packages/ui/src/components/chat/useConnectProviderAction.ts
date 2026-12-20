import { useI18n } from '@/lib/i18n';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { useNodesStore } from '@/lib/locations/nodes-store';
import { selectSettingsTarget } from '@/lib/settings/machine-target';
import { useUIStore } from '@/stores/useUIStore';

export function useConnectProviderAction(directory: string | null | undefined, closePicker: () => void) {
  const { t } = useI18n();
  const machine = nodeIdOfLocation(directory);
  const offline = useNodesStore((state) => Boolean(machine && state.nodes.get(machine)?.reach !== 'online'));
  return {
    label: offline ? `${t('chat.modelControls.addNewProvider')}: ${t('common.unavailable')}` : t('chat.modelControls.addNewProvider'),
    icon: 'add' as const,
    disabled: offline,
    onSelect() {
      if (machine && useNodesStore.getState().nodes.get(machine)?.reach !== 'online') return;
      selectSettingsTarget('opencode', machine, null);
      const ui = useUIStore.getState();
      ui.setSettingsProvidersConnectRequested(true);
      ui.setSettingsPage('providers');
      ui.setSettingsDialogOpen(true);
      closePicker();
    },
  };
}

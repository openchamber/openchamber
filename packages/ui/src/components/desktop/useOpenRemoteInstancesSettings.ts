import * as React from 'react';
import { OverlayContainerContext } from '@/components/ui/overlay-container';
import { useSettingsOverlayContainer } from '@/components/views/settingsOverlayContainer';
import { useUIStore } from '@/stores/useUIStore';

export const useOpenRemoteInstancesSettings = (closeSwitcher: () => void) => {
  const setSettingsDialogOpen = useUIStore((state) => state.setSettingsDialogOpen);
  const setSettingsPage = useUIStore((state) => state.setSettingsPage);
  const container = React.useContext(OverlayContainerContext);

  return React.useCallback(() => {
    useSettingsOverlayContainer.setState({ container });
    setSettingsPage('remote-instances');
    setSettingsDialogOpen(true);
    closeSwitcher();
  }, [closeSwitcher, container, setSettingsDialogOpen, setSettingsPage]);
};

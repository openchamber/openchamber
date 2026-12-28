import React from 'react';
import { usePanelTabShortcuts } from '@/hooks/usePanelTabShortcuts';
import { useSourceControlProviders } from '@/lib/source-control/providers/registry';
import { useTrackerDescriptors } from '@/lib/trackers/registry';

export const useSettingsSearchSources = () => {
  const trackers = useTrackerDescriptors();
  const sourceControlProviders = useSourceControlProviders();
  const panelTabs = usePanelTabShortcuts();
  return React.useMemo(() => ({ trackers, sourceControlProviders, panelTabs }), [panelTabs, sourceControlProviders, trackers]);
};

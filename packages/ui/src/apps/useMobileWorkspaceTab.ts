import React from 'react';
import { isSharedPagesSurfaceShown } from '@/components/chat/sharePages/sharedPagesShown';
import { useEffectiveDirectory } from '@/hooks/useEffectiveDirectory';
import { usePhoneGuestPanelModes } from '@/hooks/useGuestSurfaces';
import { useLeadView } from '@/hooks/useLeadView';
import { shownMobileWorkspaceTabs, type MobileWorkspaceTab } from '@/lib/mobileWorkspaceTabs';
import { isPluginContextPanelMode } from '@/lib/surfaces/modes';
import { useUIStore } from '@/stores/useUIStore';
import { useSessionUIStore } from '@/sync/session-ui-store';

function shownTabs(extensions: ReturnType<typeof usePhoneGuestPanelModes>) {
  const { mobileWorkspaceTabOrder, mobileWorkspaceHiddenTabs } = useUIStore.getState();
  return shownMobileWorkspaceTabs(mobileWorkspaceTabOrder, mobileWorkspaceHiddenTabs, extensions);
}

export function useMobileWorkspaceTab(setOpen: (open: boolean) => void) {
  const extensions = usePhoneGuestPanelModes();
  const sessionId = useSessionUIStore((state) => state.currentSessionId);
  const directory = useEffectiveDirectory();
  const { key } = useLeadView(sessionId, directory);
  const lead = Boolean(key && directory);
  const [workspaceTab, setWorkspaceTab] = React.useState<MobileWorkspaceTab>(() => shownTabs(extensions)[0]);
  const openWorkspace = React.useCallback(() => {
    const shown = shownTabs(extensions);
    const pages = isSharedPagesSurfaceShown();
    setWorkspaceTab((tab) => (
      shown.some((id) => id === tab) || (tab === 'pages' && pages) || tab === 'workflows' || (tab === 'lead' && lead)
        ? tab : shown[0]
    ));
    setOpen(true);
  }, [extensions, lead, setOpen]);
  React.useEffect(() => {
    if ((workspaceTab === 'lead' && !lead) || (isPluginContextPanelMode(workspaceTab) && !extensions.includes(workspaceTab))) {
      setWorkspaceTab(shownTabs(extensions)[0]);
    }
  }, [extensions, lead, workspaceTab]);
  return { workspaceTab, setWorkspaceTab, openWorkspace, lead };
}

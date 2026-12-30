import React from 'react';

import { useGuestPageOnScreen } from '@/hooks/useGuestPageOnScreen';
import type { GuestPage } from '@/hooks/useGuestSurfaces';
import { pluginModeFromId } from '@/lib/surfaces/modes';

import { LazyMachinePluginPaneWithOwnFallback, LazyPluginPane } from './LazyPluginPane';

const MachinePagePane: React.FC<{ nodeId: string; guestId: string; onDismiss: () => void }> = ({ nodeId, guestId, onDismiss }) => {
  const hostRef = React.useRef<HTMLDivElement>(null);
  const onScreen = useGuestPageOnScreen(hostRef);
  return (
    <div ref={hostRef} className="h-full w-full">
      {onScreen ? (
        <LazyMachinePluginPaneWithOwnFallback
          nodeId={nodeId}
          guestId={guestId}
          panelOpen
          surface="page"
          onDismiss={onDismiss}
        />
      ) : null}
    </div>
  );
};

export const GuestPagePane: React.FC<{ page: GuestPage; onDismiss: () => void }> = ({ page, onDismiss }) => {
  if (page.machine) {
    return <MachinePagePane key={page.id} nodeId={page.machine.nodeId} guestId={page.machine.guestId} onDismiss={onDismiss} />;
  }
  return <LazyPluginPane key={page.id} mode={pluginModeFromId(page.id)} surface="page" item={null} onDismiss={onDismiss} />;
};

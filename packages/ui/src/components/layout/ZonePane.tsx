import React from 'react';

import { PauseClock } from '@/components/ui/pause-clock';
import { DockedPanelSurfaceContext } from '@/hooks/usePageColors';
import type { ContextZone } from '@/lib/workspace/zones';
import { MovablePane } from './MovablePane';
import { ZoneInteractiveContext } from './zoneInteractiveContext';

export const ZonePane: React.FC<{
  zone: ContextZone;
  isOpen: boolean;
  interactive: boolean;
  hidden: boolean;
  className?: string;
  inert?: boolean;
  children: React.ReactNode;
}> = ({ zone, isOpen, interactive, hidden, className, inert, children }) => {
  return (
    <MovablePane zone={zone}>
      <div className={className} inert={inert}>
        <DockedPanelSurfaceContext.Provider value>
          <ZoneInteractiveContext.Provider value={interactive}>
            <PauseClock paused={!isOpen || hidden}>{children}</PauseClock>
          </ZoneInteractiveContext.Provider>
        </DockedPanelSurfaceContext.Provider>
      </div>
    </MovablePane>
  );
};

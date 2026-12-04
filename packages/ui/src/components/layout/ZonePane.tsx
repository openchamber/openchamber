import React from 'react';

import { PauseClock } from '@/components/ui/pause-clock';
import { DockedPanelSurfaceContext } from '@/hooks/usePageColors';
import type { ContextZone } from '@/lib/workspace/zones';
import { MovablePane } from './MovablePane';
import { ZoneClosingContext, ZoneInteractiveContext } from './zoneInteractiveContext';

export const ZonePane: React.FC<{
  zone: ContextZone;
  isOpen: boolean;
  interactive: boolean;
  hidden: boolean;
  active?: boolean;
  className?: string;
  inert?: boolean;
  children: React.ReactNode;
}> = ({ zone, isOpen, interactive, hidden, active = true, className, inert, children }) => {
  return (
    <MovablePane zone={zone}>
      <div className={className} inert={inert}>
        <DockedPanelSurfaceContext.Provider value>
          <ZoneInteractiveContext.Provider value={interactive}>
            <ZoneClosingContext.Provider value={active && !isOpen && !hidden}>
              <PauseClock paused={!isOpen || hidden}>{children}</PauseClock>
            </ZoneClosingContext.Provider>
          </ZoneInteractiveContext.Provider>
        </DockedPanelSurfaceContext.Provider>
      </div>
    </MovablePane>
  );
};

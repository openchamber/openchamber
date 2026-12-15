import React from 'react';

import { LeaveWorkStatusContext } from '@/components/chat/work-status/leaveWorkStatus';
import { ContextPanelHeaderSlotProvider } from '@/components/layout/contextPanelHeaderSlot';

export const MobileWorkspacePanel: React.FC<{ children: React.ReactNode; onLeave: () => void }> = ({ children, onLeave }) => {
  const [header, setHeader] = React.useState<HTMLDivElement | null>(null);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div ref={setHeader} className="flex h-10 min-w-0 shrink-0 items-stretch" />
      <div className="min-h-0 flex-1">
        <ContextPanelHeaderSlotProvider value={header}>
          <LeaveWorkStatusContext.Provider value={onLeave}>
            {children}
          </LeaveWorkStatusContext.Provider>
        </ContextPanelHeaderSlotProvider>
      </div>
    </div>
  );
};

import React from 'react';

import { LeaveWorkStatusContext } from '@/components/chat/work-status/leaveWorkStatus';
import { ContextPanelHeaderSlotProvider } from '@/components/layout/contextPanelHeaderSlot';
import { WorkflowsPanel } from './WorkflowsPanel';

export const MobileWorkflowsPanel: React.FC<{ directory: string | null; onLeave: () => void }> = ({ directory, onLeave }) => {
  const [header, setHeader] = React.useState<HTMLDivElement | null>(null);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div ref={setHeader} className="flex h-10 min-w-0 shrink-0 items-stretch" />
      <div className="min-h-0 flex-1">
        <ContextPanelHeaderSlotProvider value={header}>
          <LeaveWorkStatusContext.Provider value={onLeave}>
            <WorkflowsPanel directory={directory} />
          </LeaveWorkStatusContext.Provider>
        </ContextPanelHeaderSlotProvider>
      </div>
    </div>
  );
};

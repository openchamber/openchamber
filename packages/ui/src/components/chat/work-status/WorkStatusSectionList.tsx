import React from 'react';

import { WorkStatusGoalRow } from './WorkStatusGoalRow';
import { WorkStatusPrimaryGroup } from './WorkStatusPrimaryGroup';
import { WorkStatusUsageSection } from './WorkStatusUsageSection';
import { WorkStatusTelemetrySection } from './WorkStatusTelemetrySection';
import { WorkStatusSubagentsSection } from './WorkStatusSubagentsSection';
import { WorkStatusWorkflowsSection } from './WorkStatusWorkflowsSection';
import { WorkStatusTasksSection } from './WorkStatusTasksSection';
import { WorkStatusMcpSection } from './WorkStatusMcpSection';
import { WorkStatusOpenDecisionsSection } from './WorkStatusOpenDecisionsSection';
import { WorkStatusPinnedSection } from './WorkStatusPinnedSection';
import { WorkStatusContextSection } from './WorkStatusContextSection';
import { WorkStatusExtensionSection } from './WorkStatusExtensionSection';
import { useSessionRecordDemand } from '@/sync/use-sync';
import { GuestMachine } from '@/lib/guests/GuestMachine';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { isExtensionSectionId, isWorkStatusSectionVisible, type WorkStatusSectionId } from './sections';
import type { WorkStatusSectionLayout } from './useWorkStatusSectionLayout';

export const WorkStatusSectionList: React.FC<{
  sessionId: string | null;
  directory: string | null;
  repositoryEnabled: boolean;
  layout: WorkStatusSectionLayout;
  visible?: boolean;
}> = ({ sessionId, directory, repositoryEnabled, layout, visible = true }) => {
  const { extensionSections, sectionOrder, hiddenSections } = layout;
  const sectionVisible = (id: Parameters<typeof isWorkStatusSectionVisible>[1]) => isWorkStatusSectionVisible(hiddenSections, id);
  useSessionRecordDemand(sessionId, visible && sectionVisible('contextSources'));

  const secondarySections = {
    usage: <GuestMachine nodeId={nodeIdOfLocation(directory)}><WorkStatusUsageSection visible={visible} directory={directory} /></GuestMachine>,
    telemetry: <WorkStatusTelemetrySection sessionId={sessionId} directory={directory} />,
    subagents: <WorkStatusSubagentsSection sessionId={sessionId} directory={directory} />,
    tasks: <WorkStatusTasksSection sessionId={sessionId} />,
    workflows: <WorkStatusWorkflowsSection sessionId={sessionId} directory={directory} />,
    mcp: <WorkStatusMcpSection sessionId={sessionId} directory={directory} />,
    openDecisions: <WorkStatusOpenDecisionsSection sessionId={sessionId} directory={directory} visible={visible} />,
    pinned: <WorkStatusPinnedSection sessionId={sessionId} directory={directory} />,
    contextSources: <WorkStatusContextSection sessionId={sessionId} directory={directory} visible={visible} />,
  } satisfies Record<Exclude<WorkStatusSectionId, 'session' | 'repository'>, React.ReactNode>;

  return (
    <WorkStatusPrimaryGroup
      sessionId={sessionId}
      directory={directory}
      showSession={sectionVisible('session')}
      showRepository={repositoryEnabled && sectionVisible('repository')}
      goalRow={<WorkStatusGoalRow sessionId={sessionId} directory={directory} />}
    >
      {(primary) => sectionOrder.map((id) => {
        if (!sectionVisible(id)) return null;
        if (isExtensionSectionId(id)) {
          const guest = extensionSections.byId.get(id);
          if (!guest) return null;
          return <WorkStatusExtensionSection key={id} guest={guest} directory={directory} sessionId={sessionId} />;
        }
        return <React.Fragment key={id}>{id === 'session' || id === 'repository' ? primary[id] : secondarySections[id]}</React.Fragment>;
      })}
    </WorkStatusPrimaryGroup>
  );
};

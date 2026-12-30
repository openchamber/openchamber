import React from 'react';

import { WorkStatusGoalRow } from './WorkStatusGoalRow';
import { WorkStatusSettleKeyContext } from './settleContext';
import { WorkStatusPrimaryGroup } from './WorkStatusPrimaryGroup';
import { WorkStatusUsageSection } from './WorkStatusUsageSection';
import { WorkStatusTelemetrySection } from './WorkStatusTelemetrySection';
import { WorkStatusSubagentsSection } from './WorkStatusSubagentsSection';
import { WorkStatusWorkflowsSection } from './WorkStatusWorkflowsSection';
import { WorkStatusTasksSection } from './WorkStatusTasksSection';
import { WorkStatusMcpSection } from './WorkStatusMcpSection';
import { WorkStatusPinnedSection } from './WorkStatusPinnedSection';
import { WorkStatusContextSection } from './WorkStatusContextSection';
import { WorkStatusRecapSection } from './WorkStatusRecapSection';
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
    recap: <WorkStatusRecapSection sessionId={sessionId} directory={directory} visible={visible} />,
    usage: <GuestMachine nodeId={nodeIdOfLocation(directory)}><WorkStatusUsageSection visible={visible} directory={directory} /></GuestMachine>,
    telemetry: <WorkStatusTelemetrySection sessionId={sessionId} directory={directory} />,
    subagents: <WorkStatusSubagentsSection sessionId={sessionId} directory={directory} visible={visible} />,
    tasks: <WorkStatusTasksSection sessionId={sessionId} />,
    workflows: <WorkStatusWorkflowsSection sessionId={sessionId} directory={directory} />,
    mcp: <WorkStatusMcpSection sessionId={sessionId} directory={directory} />,
    pinned: <WorkStatusPinnedSection sessionId={sessionId} directory={directory} />,
    contextSources: <WorkStatusContextSection sessionId={sessionId} directory={directory} visible={visible} />,
  } satisfies Record<Exclude<WorkStatusSectionId, 'session' | 'repository'>, React.ReactNode>;

  const showRepository = repositoryEnabled && sectionVisible('repository');
  const visibleOrder = sectionOrder.filter((id) => sectionVisible(id));
  const sessionAt = visibleOrder.indexOf('session');
  const repositoryAt = visibleOrder.indexOf('repository');
  const mergedAt = showRepository && sessionAt !== -1 && repositoryAt !== -1 && Math.abs(sessionAt - repositoryAt) === 1
    ? (sessionAt < repositoryAt ? 'session' : 'repository')
    : null;

  return (
    <WorkStatusSettleKeyContext.Provider value={visible ? sessionId ?? '' : null}>
      <WorkStatusPrimaryGroup
        sessionId={sessionId}
        directory={directory}
        showSession={sectionVisible('session')}
        showRepository={showRepository}
        mergedAt={mergedAt}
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
    </WorkStatusSettleKeyContext.Provider>
  );
};

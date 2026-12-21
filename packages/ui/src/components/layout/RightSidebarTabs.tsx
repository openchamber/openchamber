import React from 'react';

import { ProjectNotesTodoPanel } from '@/components/session/project-context/ProjectNotesTodoPanel';
import { useGitStore } from '@/stores/useGitStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import { formatDirectoryName } from '@/lib/utils';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useProjectContextOwner } from '@/hooks/useProjectContextOwner';
import { CHAT_DRAFT_PROJECT_ID } from '@/lib/chatDirectories';
import type { ProjectRef } from '@/lib/projectContextApi';
import { useI18n } from '@/lib/i18n';
import { NodePlanView } from '@/components/views/NodePlanView';
import { useViewedNodePlan } from '@/lib/viewedNodePlan';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { useMachineHubProject } from './useMachineHubProject';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';

export const ProjectContextPanel: React.FC<{
  visible?: boolean;
  onActionComplete?: () => void;
  onNavigatedToChat?: () => void;
  onOpenPlan?: (plan: { id: string; title: string; projectRef: ProjectRef }) => void;
}> = ({ visible = true, onActionComplete, onNavigatedToChat, onOpenPlan }) => {
  const homeDirectory = useDirectoryStore((state) => state.homeDirectory);
  const { t } = useI18n();
  const gitDirectories = useGitStore((state) => state.directories);
  const chatSessionDirectory = useSessionUIStore((state) => state.currentSessionDirectory);

  const sessionId = useSessionUIStore((state) => state.currentSessionId);
  const plan = useViewedNodePlan((state) => state.plan);

  const projects = useProjectsStore((state) => state.projects);
  const node = nodeIdOfLocation(chatSessionDirectory);
  const projectID = useGlobalSessionsStore((state) => node && sessionId ? state.entityById.get(sessionId)?.projectID : null);
  const hubRoot = useMachineHubProject(chatSessionDirectory, projectID);
  const projectRef = useProjectContextOwner(hubRoot ?? chatSessionDirectory);
  const executionDirectory = node ? chatSessionDirectory : projectRef?.path;
  const labeledProject = React.useMemo(
    () => (projectRef ? projects.find((project) => project.id === projectRef.id) ?? null : null),
    [projectRef, projects],
  );

  const projectLabel = React.useMemo(() => {
    if (!projectRef) {
      return null;
    }
    if (projectRef.id === CHAT_DRAFT_PROJECT_ID) {
      return t('sessions.sidebar.activity.chatsTitle');
    }
    return labeledProject?.label?.trim()
      || formatDirectoryName(projectRef.path, homeDirectory)
      || projectRef.path;
  }, [homeDirectory, labeledProject, projectRef, t]);

  const canCreateWorktree = React.useMemo(() => {
    if (!projectRef || projectRef.id === CHAT_DRAFT_PROJECT_ID) {
      return false;
    }
    return Boolean(executionDirectory && gitDirectories.get(executionDirectory)?.isGitRepo);
  }, [executionDirectory, gitDirectories, projectRef]);

  if (plan && sessionId === plan.sessionId && chatSessionDirectory === plan.directory) return <NodePlanView plan={plan} />;
  return (
    <div className="h-full min-h-0 overflow-hidden bg-background">
      <ProjectNotesTodoPanel
        projectRef={projectRef}
        executionDirectory={executionDirectory ?? undefined}
        visible={visible}
        projectLabel={projectLabel}
        canCreateWorktree={canCreateWorktree}
        onActionComplete={onActionComplete}
        onNavigatedToChat={onNavigatedToChat}
        onOpenPlan={onOpenPlan}
      />
    </div>
  );
};

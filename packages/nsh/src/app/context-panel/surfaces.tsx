import { useMemo } from "react";

import { useMachineHubProject } from "@/components/layout/useMachineHubProject";
import { derivePartsLabel, deriveUserSnippet, formatMessagePreviewTime } from "@/components/layout/rawMessagePreview";
import { knowledgePanelKey } from "@/hooks/useKnowledgeDraft";
import { useProjectContextOwner } from "@/hooks/useProjectContextOwner";
import { CHAT_DRAFT_PROJECT_ID } from "@/lib/chatDirectories";
import { formatDirectoryName } from "@/lib/directoryDisplay";
import { useFieldPanelOpen } from "@/lib/dictation/fieldDictation";
import { nodeIdOfLocation } from "@/lib/locations/location";
import { formatDateTimeForPreference } from "@/lib/timeFormat";
import { useViewedNodePlan } from "@/lib/viewedNodePlan";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useGitStore } from "@/stores/useGitStore";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { useSessions } from "@/sync/sync-context";

import { t } from "../../lib/i18n";
import { memo, select } from "../../state/bind";
import { readableServer } from "../../state/connection-bridge";
import { useHook } from "../../state/hooks/use-hook";
import { useInContextPanelHeader } from "../../ui/context-panel-header-slot";
import { ContextPanelContent } from "../../ui/context-sidebar-tab";
import type { RawMessagePreview } from "../../ui/context-sidebar-tab";
import { ProjectContextPanel } from "../../ui/right-sidebar-tabs";
import { observeSessionContext } from "./session-context";

export function ContextSurface(props: { visible: boolean }) {
  const inPanelHeader = useInContextPanelHeader();
  const sessionId = select(useSessionUIStore, (state) => state.currentSessionId);
  const directory = select(useSessionUIStore, (state) => state.currentSessionDirectory);
  const timeFormat = select(useUIStore, (state) => state.timeFormatPreference);
  const sessions = useHook(() => useSessions(directory() ?? undefined));
  const page = observeSessionContext({ sessionId, directory, visible: () => props.visible, server: readableServer });
  const displayedSessions = () => {
    const session = page()?.session;
    return session ? [session] : sessions();
  };
  const preview: RawMessagePreview = {
    partsLabel: derivePartsLabel,
    userSnippet: deriveUserSnippet,
    previewTime: (timestamp) => formatMessagePreviewTime(timestamp, timeFormat()),
  };
  const formatDateTime = (timestamp: number) => formatDateTimeForPreference(timestamp, timeFormat(), {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  return (
    <ContextPanelContent
      currentSessionId={sessionId()}
      sessions={displayedSessions()}
      sessionMessages={page()?.messages ?? null}
      inPanelHeader={inPanelHeader()}
      rawMessagePreview={preview}
      formatDateTime={formatDateTime}
    />
  );
}

export function useKnowledgeOwner() {
  return useHook(() => {
    const directory = useSessionUIStore((state) => state.currentSessionDirectory);
    const sessionId = useSessionUIStore((state) => state.currentSessionId);
    const node = nodeIdOfLocation(directory);
    const projectID = useGlobalSessionsStore((state) => (node && sessionId ? state.entityById.get(sessionId)?.projectID : null));
    const hubRoot = useMachineHubProject(directory, projectID);
    const projectRef = useProjectContextOwner(hubRoot ?? directory);
    const executionDirectory = node ? directory : projectRef?.path;
    const projects = useProjectsStore((state) => state.projects);
    const homeDirectory = useDirectoryStore((state) => state.homeDirectory);
    const gitDirectories = useGitStore((state) => state.directories);
    const plan = useViewedNodePlan((state) => state.plan);
    const projectLabel = useMemo(() => {
      if (!projectRef) return null;
      if (projectRef.id === CHAT_DRAFT_PROJECT_ID) return t("sessions.sidebar.activity.chatsTitle");
      return projects.find((project) => project.id === projectRef.id)?.label?.trim()
        || formatDirectoryName(projectRef.path, homeDirectory)
        || projectRef.path;
    }, [homeDirectory, projectRef, projects]);
    const canCreateWorktree = Boolean(projectRef && projectRef.id !== CHAT_DRAFT_PROJECT_ID
      && executionDirectory && gitDirectories.get(executionDirectory)?.isGitRepo);
    return { projectRef, executionDirectory: executionDirectory ?? undefined, projectLabel, canCreateWorktree, plan };
  });
}

export function holdKnowledgeRecordings(open: () => boolean, owner = useKnowledgeOwner()): void {
  const path = memo(() => owner().projectRef?.path ?? null);
  const shown = memo(open);
  useHook(() => {
    const project = path();
    useFieldPanelOpen(project === null ? null : knowledgePanelKey(project), shown());
  });
}

export function NotesSurface(props: { visible: boolean }) {
  const owner = useKnowledgeOwner();
  return (
    <ProjectContextPanel
      visible={props.visible}
      projectRef={owner().projectRef}
      executionDirectory={owner().executionDirectory}
      projectLabel={owner().projectLabel}
      canCreateWorktree={owner().canCreateWorktree}
      plan={owner().plan}
    />
  );
}

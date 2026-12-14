import { effect, signal, untracked } from "nsh";
import { useMemo } from "react";

import { useMachineHubProject } from "@/components/layout/useMachineHubProject";
import { derivePartsLabel, deriveUserSnippet, formatMessagePreviewTime } from "@/components/layout/rawMessagePreview";
import { useProjectContextOwner } from "@/hooks/useProjectContextOwner";
import { CHAT_DRAFT_PROJECT_ID } from "@/lib/chatDirectories";
import { formatDirectoryName } from "@/lib/directoryDisplay";
import { nodeIdOfLocation } from "@/lib/locations/location";
import { opencodeClient } from "@/lib/opencode/client";
import type { Session } from "@/lib/opencode/model";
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
import { sessions as nativeSessions, status } from "../../sources/desktop-data";
import { memo, select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { captureRuntimeInstance } from "../../state/runtime-switch";
import { useInContextPanelHeader } from "../../ui/context-panel-header-slot";
import { ContextPanelContent } from "../../ui/context-sidebar-tab";
import type { ContextPanelContentProps, RawMessagePreview } from "../../ui/context-sidebar-tab";
import { ProjectContextPanel } from "../../ui/right-sidebar-tabs";
import { contextMessagePage } from "./context-message-page";

export function ContextSurface(props: { visible: boolean }) {
  const inPanelHeader = useInContextPanelHeader();
  const sessionId = select(useSessionUIStore, (state) => state.currentSessionId);
  const directory = select(useSessionUIStore, (state) => state.currentSessionDirectory);
  const timeFormat = select(useUIStore, (state) => state.timeFormatPreference);
  const sessions = useHook(() => useSessions(directory() ?? undefined));
  const loaded = signal<{
    directory: string;
    session: Session;
    messages: NonNullable<ContextPanelContentProps["sessionMessages"]>;
    runtimeIsCurrent: () => boolean;
  } | null>(null);
  const current = () => {
    const page = loaded();
    return page && page.session.id === sessionId() && page.directory === directory() && page.runtimeIsCurrent() ? page : null;
  };
  const displayedSessions = () => {
    const page = current();
    return page ? [page.session] : sessions();
  };
  const working = memo(() => nativeSessions().items.find((row) => row.id === sessionId())?.busy === true);
  const connection = memo(() => {
    const state = status();
    return state.state === "open" ? state.server : null;
  });
  effect(() => {
    const id = sessionId();
    const dir = directory();
    const connected = connection();
    const busy = working();
    if (!id || !dir || !props.visible || !connected) return;
    if (busy && untracked(current)) return;
    let cancelled = false;
    const runtimeIsCurrent = captureRuntimeInstance();
    void Promise.all([
      opencodeClient.getSession(id, dir),
      opencodeClient.getSessionMessages(id, { limit: 100, order: "desc" }, dir),
    ]).then(([session, page]) => {
      if (cancelled || !runtimeIsCurrent()) return;
      const messages = contextMessagePage(page.items, session.revert?.messageID);
      loaded.set({ directory: dir, session, messages, runtimeIsCurrent });
    }).catch((error) => {
      if (!cancelled) console.warn("[context-panel] failed to read session context", error);
    });
    return () => { cancelled = true; };
  });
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
      sessionMessages={current()?.messages ?? null}
      inPanelHeader={inPanelHeader}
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

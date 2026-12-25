import { collectSessionMoveDescendants } from "@/components/session/sidebar/sessions/sessionSubtreeActions";
import { nodeIdOfLocation } from "@/lib/locations/location";
import { matchSidebarHubProject } from "@/lib/locations/matchSidebarHubProject";
import { machineProjectOfSession, nodeMarkOf, useNodesStore } from "@/lib/locations/nodes-store";
import { machineSessionEvidenceOf } from "@/lib/locations/useMachineSessionEvidence";
import { normalizePath } from "@/lib/pathNormalization";
import { buildSessionTreeMoveMessages, requestSessionTreeMove, useIsSessionWorktreeMovePending } from "@/lib/worktrees/sessionWorktreeMove";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";

import { translateUi } from "../../lib/i18n/ui-translate";
import { memo, select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import type { FolderGoneMoveHost } from "../../ui/use-folder-gone-move";
import { opencodeProjects } from "../projects/opencode-projects";

export function folderGoneMove(source: { readonly sessionId: string | null; readonly directory: string | null }) {
  const mark = select(useNodesStore, (state) => nodeMarkOf(state.nodes, source.directory));
  const projectID = select(useGlobalSessionsStore, (state) => state.entityById.get(source.sessionId ?? "")?.projectID ?? null);
  const active = select(useGlobalSessionsStore, (state) => state.activeSessions);
  const archived = select(useGlobalSessionsStore, (state) => state.archivedSessions);
  const projects = select(useProjectsStore, (state) => state.projects);
  const authoritativeProjects = opencodeProjects();
  const movePending = useHook(() => useIsSessionWorktreeMovePending(source.sessionId ?? ""));
  const machineCheckout = memo(() => {
    const machine = mark();
    const id = projectID();
    if (!machine) return null;
    const resolved = machineProjectOfSession(machine, { directory: source.directory, projectID: id }, machineSessionEvidenceOf(active(), archived()))?.directory;
    if (resolved || !id) return resolved ?? null;
    const canonical = normalizePath(authoritativeProjects().find((project) => project.id === id)?.worktree ?? null);
    if (!canonical || !projects().some((project) => normalizePath(project.path) === canonical)) return null;
    const checkouts = machine.projects.filter((project) => matchSidebarHubProject(project, new Set([canonical])) === canonical);
    return checkouts.length === 1 ? checkouts[0]?.directory ?? null : null;
  });
  return {
    machineName: () => mark()?.name ?? null,
    host: {
      activeSession: () => ({ sessionId: source.sessionId, directory: source.directory ?? "" }),
      get nodeId() { return nodeIdOfLocation(source.directory); },
      get machineCheckout() { return machineCheckout(); },
      get movePending() { return movePending(); },
      readSession: (id) => useGlobalSessionsStore.getState().entityById.get(id),
      moveDescendants: (root) => collectSessionMoveDescendants(root, []),
      requestProjectMove: (move) => requestSessionTreeMove({
        ...move,
        messages: buildSessionTreeMoveMessages(translateUi, { success: "sessions.moveSession.success", failure: "sessions.moveSession.failed" }),
      }),
    } satisfies FolderGoneMoveHost,
  };
}

import { resolveSessionMenuPlacement } from "@/components/session/sidebar/sessions/sessionMenuPlacement";
import type { Session } from "@/lib/opencode/model";
import { normalizePath } from "@/lib/pathNormalization";
import { useSidebarSpaces } from "@/lib/spaces/spaces-store";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import type { WorktreeMetadata } from "@/types/worktree";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { nativeSidebarLists } from "../../ported/components/session/sidebar/nativeSidebarLists";
import { memo, select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { opencodeProjects } from "../projects/opencode-projects";

export type SessionMenuPlacement = ReturnType<typeof resolveSessionMenuPlacement>;

export function sessionMenuPlacements(): (session: Session) => SessionMenuPlacement {
  const projects = select(useProjectsStore, (state) => state.projects);
  const worktreeMetadata = select(useSessionUIStore, (state) => state.worktreeMetadata);
  const globalSessions = select(useGlobalSessionsStore, (state) => state.activeSessions);
  const spaces = useHook(() => useSidebarSpaces(true));
  const authoritativeProjects = opencodeProjects();

  const sessionById = memo(() => {
    const byId = new Map<string, Session>();
    for (const session of nativeSidebarLists().sessions) byId.set(session.id, session);
    for (const session of globalSessions()) byId.set(session.id, session);
    return byId;
  });
  const sources = memo(() => {
    const metadata = worktreeMetadata();
    const byId = sessionById();
    return {
      projects: projects(),
      availableWorktreesByProject: new Map<string, WorktreeMetadata[]>(nativeSidebarLists().worktreesByProject),
      authoritativeProjects: authoritativeProjects(),
      spaces: spaces(),
      isVSCode: false,
      activeSessions: [...byId.values()],
      resolveLegacyScope: (entry: Session) => normalizePath(metadata.get(entry.id)?.projectDirectory ?? entry.directory ?? null),
      lookup: (id: string) => byId.get(id),
    };
  });
  return (session) => resolveSessionMenuPlacement(session, sources());
}

import type { Session } from "@/lib/opencode/model";
import type { SessionGroup } from "@/components/session/sidebar/types";
import { useResumeOpenCodeFolder } from "@/components/projects/useOpenCodeTrustPause";
import { countArchiveAllOutcome, selectArchiveAllSessionIds, withArchiveAllSubtrees } from "@/components/session/sidebar/projects/archiveAllSessions";
import { getProjectLabel, grantGroupAccess } from "@/components/session/sidebar/projects/sessionProjectListActions";
import { collectSessionSubtreeIds } from "@/components/session/sidebar/sessions/sessionSubtreeActions";
import { useProjectFolderMissing } from "@/components/session/sidebar/projects/useProjectFolderMissing";
import { useOpenProjectOnBoard } from "@/components/sourceBoard/openTrackerItem";
import { useProjectFileManager } from "@/hooks/useProjectFileManager";
import { useRuntimeAPIs } from "@/hooks/useRuntimeAPIs";
import { machinePathOf } from "@/lib/locations/location";
import { sessionEvents } from "@/lib/sessionEvents";
import { isSessionPinned } from "@/lib/sessionPins";
import { isSessionInWork } from "@/lib/sessionWorkMetadata";
import { formatPathForDisplay } from "@/lib/utils";
import { useSessionPinnedStore } from "@/stores/useSessionPinnedStore";
import { useUIStore } from "@/stores/useUIStore";
import { isSessionBusyNow } from "@/sync/session-actions";
import { ensureLineageLoaded } from "@/sync/session-children-window";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { useSyncRuntime } from "@/sync/sync-runtime-context";

import { withLocalReveal } from "../../sources/server-locality";
import { useHook } from "../../state/hooks/use-hook";
import type { SessionProjectScrollerActions, SessionProjectScrollerModel } from "../../ui/session-project-scroller";

async function archiveTargets(groups: SessionGroup[]) {
  if (!(await ensureLineageLoaded(groups.flatMap((group) => group.sessions.map((node) => node.session.id))))) return null;
  const pinnedIds = useSessionPinnedStore.getState().ids;
  const isKept = (session: Session) => isSessionPinned(pinnedIds, session.directory, session.id)
    || isSessionBusyNow(session.id)
    || isSessionInWork(session);
  return withArchiveAllSubtrees(
    selectArchiveAllSessionIds(groups, isKept),
    (id) => collectSessionSubtreeIds(id, [], false),
    isSessionBusyNow,
  );
}

export const projectNames: Pick<SessionProjectScrollerModel, "projectLabel" | "projectDescription"> = {
  projectLabel: getProjectLabel,
  projectDescription: (path, home) => formatPathForDisplay(machinePathOf(path), home),
};

export function projectActions() {
  const hooked = useHook(() => {
    const files = withLocalReveal(useRuntimeAPIs().files);
    return {
      files,
      fileManager: useProjectFileManager(files?.getFileManager),
      spacesEnabled: useUIStore((state) => state.isolatedSpacesEnabled),
      openProjectOnBoard: useOpenProjectOnBoard(),
      resumeFolder: useResumeOpenCodeFolder(),
      childStores: useSyncRuntime().childStores,
    };
  });
  return {
    get openProjectOnBoard() { return hooked().openProjectOnBoard ?? undefined; },
    get openSpacesPage() {
      return hooked().spacesEnabled ? (id: string) => useUIStore.getState().setSpacesPageProjectId(id) : undefined;
    },
    get fileManager() { return hooked().fileManager ?? undefined; },
    projectFolderMissing: (directory) => useHook(() => useProjectFolderMissing(directory())),
    get revealProjectFolder() {
      const { files, fileManager } = hooked();
      if (!files?.revealPath || (files.getFileManager && !fileManager)) return undefined;
      return async (path: string) => { await files.revealPath?.(path); };
    },
    reviewTrust: (directory) => { void hooked().resumeFolder(directory); },
    grantAccess: (row) => { void grantGroupAccess(row, hooked().childStores); },
    deleteArchivedSessions: (sessions) => sessionEvents.requestDelete({ sessions: [...sessions], mode: "session" }),
    archiveTargets,
    archiveSessions: (ids) => useSessionUIStore.getState().archiveSessions(ids),
    archiveOutcome: (targets, failedIds) => countArchiveAllOutcome([...targets], [...failedIds]),
  } satisfies Partial<SessionProjectScrollerActions>;
}

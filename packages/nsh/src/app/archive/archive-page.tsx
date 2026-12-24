import type { Accessor } from "nsh";

import { useSearchScopes } from "@/components/search/searchScopes";
import type { GitWorktreeArchive } from "@/lib/api/types";
import { sessionEvents } from "@/lib/sessionEvents";
import type { ProjectRef } from "@/lib/worktrees/worktreeManager";
import { useUIStore } from "@/stores/useUIStore";

import { select, snapshot } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { ArchiveSessionsView, type ArchiveSearchRequest } from "../../ui/archive-view";
import { worktreeArchiveActions } from "../worktrees/archive-actions";
import { archiveModel } from "./archive-model";
import { archiveSearch, openArchiveSearchHit } from "./archive-search";

export function ArchiveHost(props: { layout: "page" | "mobile"; onLeave: () => void; testID?: string }) {
  const model = archiveModel();
  const scopes = useHook(() => useSearchScopes());
  const worktrees = worktreeArchiveActions(props.testID ? `${props.testID}-worktree-dialog` : undefined);
  return (
    <ArchiveSessionsView
      testID={props.testID}
      layout={props.layout}
      onLeave={props.onLeave}
      sessions={model.sessions()}
      buckets={model.buckets()}
      sessionsStatus={model.status()}
      labelOf={model.labelOf}
      isSpaceArchive={model.isSpaceArchive}
      parentTitles={model.parentTitles()}
      worktreeGroups={model.worktreeGroups}
      worktreeArchiveBusy={(archiveId: string) => worktrees.busyIds().has(archiveId)}
      onRestoreWorktree={(project: ProjectRef, archive: GitWorktreeArchive) => { void worktrees.restore(project, archive); }}
      onDeleteWorktree={(project: ProjectRef, archive: GitWorktreeArchive) => { void worktrees.remove(project, archive); }}
      worktreeArchiveDialog={<>{() => worktrees.renderDialog()}</>}
      searchScopes={scopes()}
      conversationSearch={(request: Accessor<ArchiveSearchRequest | null>) => archiveSearch(model, request)}
      openSessionLink={openArchiveSearchHit}
      requestDelete={(sessions) => sessionEvents.requestDelete({ sessions: [...sessions], mode: "session" })}
    />
  );
}

export function ArchivePage(props: { testID?: string }) {
  const open = select(useUIStore, (state) => state.isArchivePageOpen);
  const openCount = select(useUIStore, (state) => state.archivePageOpenCount);
  const leave = () => snapshot(useUIStore).setArchivePageOpen(false);
  return (
    <Each of={open() ? [openCount()] : []} key={(generation) => generation}>
      {() => <ArchiveHost testID={props.testID} layout="page" onLeave={leave} />}
    </Each>
  );
}

import { host, View } from "nsh";

import { WorktreeSectionContent } from "../../src/ui/worktree-section-content";
import {
  worktreeArchives,
  worktreeRows,
  worktreeSectionContentStates,
} from "../../src/ui/worktree-section-content.states";
import { probe } from "../probe";

function RowStates() {
  const projectRef = { id: "project-app", path: "/work/app" };
  return (
    <>
      <View testID="worktrees-rows-frame" style={{ width: 480 }}>
        <WorktreeSectionContent
          testID="worktrees-rows"
          projectRef={projectRef}
          isGitRepository
          worktrees={worktreeRows}
          archives={worktreeArchives}
          archiveBusyIds={new Set(["a2"])}
          formatPathForDisplay={(path) => path.replace("/work", "~")}
          onDeleteWorktree={(worktree) => probe(`delete:${worktree.path}`)()}
          onRestoreArchive={(_project, archive) => probe(`restore:${archive.id}`)()}
          onDeleteArchive={(_project, archive) => probe(`delete-archive:${archive.id}`)()}
        />
      </View>
      <View testID="worktrees-mobile-frame" style={{ width: 360 }}>
        <WorktreeSectionContent testID="worktrees-mobile" projectRef={projectRef} worktrees={worktreeRows} deviceInfo={{ isMobile: true, isTablet: false }} />
      </View>
      <View testID="worktrees-loading-frame" style={{ width: 480 }}>
        <WorktreeSectionContent testID="worktrees-loading" projectRef={projectRef} isLoadingWorktrees />
      </View>
      <View testID="worktrees-git-only-frame" style={{ width: 480 }}>
        <WorktreeSectionContent testID="worktrees-git-only" projectRef={projectRef} isGitRepository={false} />
      </View>
    </>
  );
}

export function WorktreeSectionContentFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {worktreeSectionContentStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <WorktreeSectionContent testID={state.id} projectRef={state.projectRef} />
        </View>
      ))}
      {host.params.rows === "true" ? <RowStates /> : null}
    </View>
  );
}

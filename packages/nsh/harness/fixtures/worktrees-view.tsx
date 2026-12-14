import { host, platform, signal, View } from "nsh";

import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";

import { showLocale } from "../../src/lib/i18n";
import { select } from "../../src/state/bind";
import { WorktreesView } from "../../src/ui/worktrees-view";
import {
  otherWorktreesViewProject,
  worktreesViewFixtureStates,
  worktreesViewHeight,
  worktreesViewLocale,
  worktreesViewProject,
} from "../../src/ui/worktrees-view.states";
import { probe } from "../probe";

export function WorktreesViewFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const states = worktreesViewFixtureStates(String(host.params.state ?? host.params.unit ?? ""));
  const ready = signal(false);
  void showLocale(worktreesViewLocale).then((loaded) => ready.set(loaded));

  const setNewWorktreeDialogOpen = useUIStore.getState().setNewWorktreeDialogOpen;
  useProjectsStore.setState({
    projects: [worktreesViewProject, otherWorktreesViewProject],
    activeProjectId: otherWorktreesViewProject.id,
    setActiveProjectIdOnly: (id) => {
      probe(`active:${id}`)();
      useProjectsStore.setState({ activeProjectId: id });
    },
  });
  useUIStore.setState({
    worktreesPageProjectId: states[0].projectId,
    isNewWorktreeDialogOpen: false,
    setNewWorktreeDialogOpen: (open) => {
      probe(`dialog:${open}:${useProjectsStore.getState().activeProjectId}`)();
      setNewWorktreeDialogOpen(open);
    },
  });
  const opened = select(useUIStore, (state) => state.isNewWorktreeDialogOpen);
  const active = select(useProjectsStore, (state) => state.activeProjectId);

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {ready() ? states.map(({ id, width, direction, projectId }) => (
        <View testID={`${id}-frame`} style={{ width, height: worktreesViewHeight, direction }}>
          <WorktreesView testID={id} />
          {opened() && active() === projectId ? (
            <View testID={`${id}-dialog-requested`} accessibilityElementsHidden class="pointer-events-none absolute bottom-0 start-0 z-20 size-px" />
          ) : null}
        </View>
      )) : null}
    </View>
  );
}

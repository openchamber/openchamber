import { View } from "nsh";

import type { ProjectActionsRunner } from "@/components/layout/useProjectActionsRunner";
import { useUIStore } from "@/stores/useUIStore";

import { ProjectActionsDialog } from "../../src/ui/project-actions-dialog";
import {
  fixtureProjectActionRuns,
  fixtureProjectActions,
  fixtureShownActionId,
  PROJECT_ACTIONS_DIALOG_ID,
  PROJECT_ACTIONS_DIALOG_NO_PROJECT_ID,
} from "../../src/ui/project-actions-dialog.states";
import { probe } from "../probe";

const runner: ProjectActionsRunner = {
  available: true,
  actions: fixtureProjectActions,
  shown: fixtureProjectActions.find((action) => action.id === fixtureShownActionId) ?? null,
  isLoading: false,
  observe: () => {
    probe("observe")();
    return probe("unobserve");
  },
  runOf: (action) => fixtureProjectActionRuns.get(action.id) ?? null,
  select: (action) => probe(`select:${action.id}`)(),
  run: (action) => probe(`run:${action.id}`)(),
  stop: (action) => probe(`stop:${action.id}`)(),
  toggle: (action) => probe(`toggle:${action.id}`)(),
  openSettings: probe("settings"),
};

const noProject: ProjectActionsRunner = {
  ...runner,
  available: false,
  actions: [],
  shown: null,
  observe: () => probe("no-project:unobserve"),
  runOf: () => null,
};

export function ProjectActionsDialogFixture() {
  useUIStore.setState({ isProjectActionsDialogOpen: true });
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground w-[1280px] h-[800px]">
      <ProjectActionsDialog testID={PROJECT_ACTIONS_DIALOG_NO_PROJECT_ID} runner={noProject} />
      <ProjectActionsDialog testID={PROJECT_ACTIONS_DIALOG_ID} runner={runner} />
    </View>
  );
}

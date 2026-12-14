import type { ProjectActionRun } from "@/components/layout/useProjectActionsRunner";
import type { OpenChamberProjectAction } from "@/lib/openchamberConfig";

export const PROJECT_ACTIONS_DIALOG_ID = "project-actions-dialog";
export const PROJECT_ACTIONS_DIALOG_NO_PROJECT_ID = "project-actions-dialog-no-project";

export const fixtureProjectActions: OpenChamberProjectAction[] = [
  { id: "dev", name: "Dev server", command: "bun run dev", icon: "play" },
  { id: "build", name: "Build", command: "bun run build", icon: "build" },
  { id: "lint", name: "Lint every package in the monorepo before pushing", command: "bun run lint", icon: "lint", source: "shared" },
  { id: "__openchamber_auto_discover_preview__", name: "Find preview", command: "" },
];

export const fixtureProjectActionRuns: ReadonlyMap<string, ProjectActionRun> = new Map([
  ["dev", { directory: "/repo", actionId: "dev", tabId: "t1", sessionId: "s1", executionId: "e1", status: "running" }],
  ["build", { directory: "/repo", actionId: "build", tabId: "t2", sessionId: "s2", executionId: "e2", status: "stopping" }],
]);

export const fixtureShownActionId = "lint";

export const projectActionsDialogItemIds = [...fixtureProjectActions.map((action) => action.id), "__configure_project_actions__"].map(
  (value) => `${PROJECT_ACTIONS_DIALOG_ID}-command-${value}`,
);

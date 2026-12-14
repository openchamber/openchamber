import type { ProjectActionRun } from "@/components/layout/useProjectActionsRunner";
import type { ProjectActionRunIndicatorProps } from "./project-action-run-indicator";

export const projectActionRunIndicatorLocale = "de";

export const agentRun: ProjectActionRun = {
  directory: "/fixture/project-action-run-indicator",
  actionId: "preview",
  tabId: "agent-tab",
  sessionId: "agent-terminal",
  executionId: "agent-execution",
  status: "running",
};

export const manualRun: ProjectActionRun = {
  ...agentRun,
  actionId: "build",
  tabId: "manual-tab",
  sessionId: "manual-terminal",
  executionId: "manual-execution",
};

type State = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: Omit<ProjectActionRunIndicatorProps, "testID">;
  startedByAgent?: boolean;
};

export const projectActionRunIndicatorStates: readonly State[] = [
  { id: "project-action-run-indicator-hidden", width: 320, direction: "ltr", props: { run: null } },
  { id: "project-action-run-indicator-idle", width: 320, direction: "ltr", props: { run: null, showIdle: true, className: "ms-auto" } },
  { id: "project-action-run-indicator-running", width: 320, direction: "ltr", props: { run: manualRun, showIdle: true, className: "ms-auto" } },
  { id: "project-action-run-indicator-missing-tab", width: 320, direction: "ltr", props: { run: { ...agentRun, tabId: "missing-tab" } } },
  { id: "project-action-run-indicator-other-directory", width: 320, direction: "ltr", props: { run: { ...agentRun, directory: `${agentRun.directory}/other` } } },
  { id: "project-action-run-indicator-running-large", width: 320, direction: "ltr", props: { run: agentRun, large: true }, startedByAgent: true },
  { id: "project-action-run-indicator-stopping", width: 320, direction: "ltr", props: { run: { ...agentRun, status: "stopping" }, large: true, className: "ms-auto" }, startedByAgent: true },
  { id: "project-action-run-indicator-waiting-for-preview", width: 320, direction: "ltr", props: { run: { ...agentRun, status: "waiting-for-preview" }, showIdle: true, className: "ms-auto" }, startedByAgent: true },
  { id: "project-action-run-indicator-narrow", width: 112, direction: "ltr", props: { run: agentRun, className: "ms-auto" }, startedByAgent: true },
  { id: "project-action-run-indicator-rtl", width: 320, direction: "rtl", props: { run: agentRun, className: "ms-auto" }, startedByAgent: true },
];

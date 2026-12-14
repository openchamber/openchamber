import type { ProjectActionRun, ProjectActionRunStatus } from "@/components/layout/useProjectActionsRunner";
import type { OpenChamberProjectAction } from "@/lib/openchamberConfig";
import { AUTO_DISCOVER_ACTION_ID } from "@/lib/projectActions";

export const HEADER_BUTTON_CLASS =
  "inline-flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-interactive-hover hover:text-foreground focus-visible:text-foreground disabled:pointer-events-none disabled:opacity-50";

export const HEADER_DIRECTORY = "/Users/dev/app";
export const WORKTREE_DIRECTORY = "/Users/dev/app-feature";
export const HEADER_PROJECT = { id: "header-project", path: HEADER_DIRECTORY };
export const PREVIEW_URL = "http://localhost:5173";
export const HEADER_PREFIX = "header-project-controls";

export const headerActions = [
  { id: "dev", name: "Dev server", command: "bun run dev", icon: "server" },
  { id: "build", name: "Build the desktop app with every platform target enabled", command: "bun run build", icon: "build", source: "shared", runIn: "parent", autoOpenUrl: true, openUrl: "http://localhost:4000" },
  { id: "test", name: "Перевірити зміни", command: "bun test", icon: "test" },
] as const satisfies readonly OpenChamberProjectAction[];

export const autoDiscoverAction = (name: string): OpenChamberProjectAction => ({
  id: AUTO_DISCOVER_ACTION_ID, name, command: "", icon: "scan-2", autoOpenUrl: true,
});

export type HeaderProjectControlsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  kind?: "controls";
  available: boolean;
  shown: OpenChamberProjectAction | "auto" | null;
  noRunner?: boolean;
  emptyMenu?: boolean;
  autoOnly?: boolean;
  runStatus?: ProjectActionRunStatus;
  isLoading?: boolean;
  previewUrl?: string;
  startedByAgent?: boolean;
  runDirectory?: string;
};

export const headerRunOf = (state: HeaderProjectControlsState, action: OpenChamberProjectAction): ProjectActionRun | null =>
  state.runStatus && action.id === (state.shown === "auto" ? AUTO_DISCOVER_ACTION_ID : state.shown?.id)
    ? { directory: state.runDirectory ?? HEADER_DIRECTORY, actionId: action.id, tabId: `tab-${state.id}`, sessionId: "ses_1", executionId: "exec-1", status: state.runStatus }
    : null;

export function fixtureActions(state: HeaderProjectControlsState, autoLabel: string) {
  const auto = autoDiscoverAction(autoLabel);
  return {
    shown: state.shown === "auto" ? auto : state.shown,
    actions: state.emptyMenu ? [] : state.autoOnly ? [auto] : [...headerActions, auto],
  };
}

function state(name: string, overrides: Partial<HeaderProjectControlsState> = {}): HeaderProjectControlsState {
  return {
    id: `${HEADER_PREFIX}-${name}`, width: 240, direction: "ltr", available: true, shown: headerActions[0], ...overrides,
  };
}

export const headerProjectControlsStates: readonly HeaderProjectControlsState[] = [
  state("idle"),
  state("running", { runStatus: "running", previewUrl: PREVIEW_URL, startedByAgent: true, runDirectory: WORKTREE_DIRECTORY }),
  state("running-no-preview", { shown: headerActions[1], runStatus: "running" }),
  state("waiting", { shown: "auto", runStatus: "waiting-for-preview" }),
  state("stopping", { runStatus: "stopping" }),
  state("loading", { shown: headerActions[2], isLoading: true }),
  state("auto", { shown: "auto", autoOnly: true }),
  state("missing-runner", { noRunner: true }),
  state("unavailable", { available: false }),
  state("no-action", { shown: null }),
  state("empty-menu", { emptyMenu: true }),
  state("controls", { kind: "controls" }),
  state("lifecycle"),
  state("narrow", { width: 56, shown: headerActions[1] }),
  state("rtl", { width: 96, direction: "rtl", shown: headerActions[2], runStatus: "running", previewUrl: PREVIEW_URL }),
];

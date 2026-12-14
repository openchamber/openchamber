const projectDirectory = "/__openchamber_reference__/directory-action-indicator/project";
const worktreeDirectory = `${projectDirectory}/worktree`;

export const directoryActionIndicatorFixture = {
  id: "directory-action-indicator",
  phaseEvent: "directory-action-indicator:phase",
  initialPhase: "running",
  paddingBlock: 64,
  paddingInline: 112,
  gap: 48,
  slotSize: 14,
  labelKey: "sessions.sidebar.projectAction.active",
  directories: {
    project: {
      directory: `${projectDirectory}/`,
      key: projectDirectory,
      markId: "directory-action-project-mark",
      popupId: "directory-action-project-tooltip",
    },
    worktree: {
      directory: worktreeDirectory,
      key: worktreeDirectory,
      markId: "directory-action-worktree-mark",
      popupId: "directory-action-worktree-tooltip",
    },
  },
} as const;

export const directoryActionIndicatorPhases = [
  { id: "interactive", project: false, worktree: false },
  { id: "starting", project: true, worktree: false },
  { id: "running", project: true, worktree: false },
  { id: "output", project: true, worktree: false },
  { id: "worktree-running", project: true, worktree: true },
  { id: "stopping", project: true, worktree: true },
  { id: "exited", project: false, worktree: true },
] as const;

export const directoryActionIndicatorTooltipStates = [
  { id: "hover-open", phase: "running", steps: ["hover-mark"], popup: "project" },
  { id: "hover-out", phase: "running", steps: ["hover-mark", "move-off"], popup: null },
  { id: "escape", phase: "running", steps: ["hover-mark", "press-escape"], popup: null },
  { id: "tab-skip", phase: "running", steps: ["press-tab"], popup: null },
  { id: "touch-short", phase: "running", steps: ["tap-mark"], popup: null },
  { id: "touch-open", phase: "running", steps: ["hold-mark"], popup: "project" },
  { id: "touch-release", phase: "running", steps: ["hold-mark", "release-touch", "wait-for-close"], popup: null },
] as const;

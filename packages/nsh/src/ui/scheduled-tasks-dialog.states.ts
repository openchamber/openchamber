import type { ProjectEntry } from "@/lib/api/types";
import type { ScheduledTask } from "@/lib/scheduledTasksApi";

export const scheduledTaskProjects: ProjectEntry[] = [
  { id: "base", path: "/projects/workbench", label: "Workbench", icon: "code" },
  { id: "empty", path: "/projects/empty", label: "Empty project" },
  { id: "loading", path: "/projects/loading", label: "Loading project" },
  { id: "error", path: "/projects/error", label: "Unavailable project" },
  { id: "statuses", path: "/projects/statuses", label: "Run history" },
];

const baseTask = {
  id: "digest",
  enabled: true,
  name: "Daily digest",
  schedule: { kind: "daily", time: "09:00" },
  execution: { prompt: "Summarize the open work", useDefaults: true },
  state: { createdAt: 1, updatedAt: 1 },
} satisfies ScheduledTask;

export const scheduledTaskLoadError = "Could not reach the scheduler";
export const scheduledTaskSession = "digest-session";
export const scheduledTaskLoopFile = "/projects/workbench/checks/loop.md";
export const scheduledTaskClock = Date.now();

export function scheduledTaskFixtureTasks(project: string): ScheduledTask[] {
  if (project === "base") return [
    {
      ...baseTask,
      state: { ...baseTask.state, lastSessionId: scheduledTaskSession, nextRunAt: scheduledTaskClock + 120_000 },
    },
    {
      ...baseTask,
      id: "loop",
      name: "مراجعة المهام الطويلة قبل إرسال التقرير إلى الفريق",
      enabled: false,
      loopFile: scheduledTaskLoopFile,
      loopApproval: "outdated",
      targetSessionId: "existing-thread",
      schedule: { kind: "weekly", weekdays: [1, 5], time: "12:30", timezone: "UTC" },
      execution: { prompt: "Review", providerID: "openai", modelID: "gpt-5", variant: "high", agent: "build" },
      state: { ...baseTask.state, lastStatus: "error", lastRunAt: scheduledTaskClock - 180_000, lastError: "The loop could not finish.", lastRunIsolated: true, lastRunBranch: "work/digest" },
    },
  ];
  if (project !== "statuses") return [];
  return (["running", "queued", "sent", "skipped", "failed", "cancelled", "success", "idle"] as const).map((status) => ({
    ...baseTask,
    id: status,
    name: status,
    loopApproval: status === "idle" ? "required" : undefined,
    state: {
      ...baseTask.state,
      lastRunAt: status === "queued" ? undefined : scheduledTaskClock - 240_000,
      lastStatus: status,
      lastRunIsolated: status === "sent",
      lastError: status === "queued" || status === "skipped" ? "The previous run did not finish." : undefined,
    },
  }));
}

export const scheduledTasksDialogStates = [
  { id: "scheduled-tasks-dialog-base", project: "base", layout: "page", width: 960, height: 510, direction: "ltr" },
  { id: "scheduled-tasks-dialog-empty", project: "empty", layout: "page", width: 960, height: 380, direction: "ltr" },
  { id: "scheduled-tasks-dialog-loading", project: "loading", layout: "page", width: 960, height: 380, direction: "ltr" },
  { id: "scheduled-tasks-dialog-error", project: "error", layout: "page", width: 960, height: 380, direction: "ltr" },
  { id: "scheduled-tasks-dialog-statuses", project: "statuses", layout: "page", width: 960, height: 1600, direction: "ltr" },
  { id: "scheduled-tasks-dialog-narrow", project: "base", layout: "mobile", width: 360, height: 600, direction: "ltr" },
  { id: "scheduled-tasks-dialog-rtl", project: "base", layout: "mobile", width: 360, height: 600, direction: "rtl" },
] as const;

export const scheduledTasksTranslatedState = {
  ...scheduledTasksDialogStates[6],
  id: "scheduled-tasks-dialog-translated",
} as const;

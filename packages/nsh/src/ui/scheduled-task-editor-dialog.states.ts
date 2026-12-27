import type { ScheduledTask } from "@/lib/scheduledTasksApi";

export type ScheduledTaskEditorDialogState = {
  id: string;
  direction: "ltr" | "rtl";
  mobile: boolean;
  task: ScheduledTask;
  scopes: { id: string; label: string }[];
};

export const SCHEDULED_TASK_EDITOR_FRAME = { width: 900, height: 760 };
export const SCHEDULED_TASK_PROJECT = { id: "proj-app", path: "/work/app" };

const task = (overrides: Partial<ScheduledTask> & Pick<ScheduledTask, "schedule">): ScheduledTask => ({
  id: "task-1",
  name: "Nightly triage",
  enabled: true,
  execution: { prompt: "Triage the new issues and label them.", providerID: "anthropic", modelID: "claude-sonnet", agent: "build" },
  state: { createdAt: 1_700_000_000_000, updatedAt: 1_700_000_000_000 },
  ...overrides,
});

const DAILY: ScheduledTaskEditorDialogState = {
  id: "sched-daily",
  direction: "ltr",
  mobile: false,
  task: task({ schedule: { kind: "daily", times: ["09:00", "18:30"], timezone: "UTC" } }),
  scopes: [],
};

export const scheduledTaskEditorDialogStates: readonly ScheduledTaskEditorDialogState[] = [
  DAILY,
  { ...DAILY, id: "sched-weekly", task: task({ schedule: { kind: "weekly", times: ["08:00"], weekdays: [1, 3, 5], timezone: "Europe/Kyiv" }, runInWorktree: true, baseBranch: "main" }) },
  { ...DAILY, id: "sched-once", task: task({ schedule: { kind: "once", date: "2030-05-01", time: "14:15", timezone: "UTC" }, execution: { prompt: "Release notes.", useDefaults: true } }) },
  { ...DAILY, id: "sched-cron", task: task({ schedule: { kind: "cron", cron: "not a cron", timezone: "UTC" } }) },
  { ...DAILY, id: "sched-goal", task: task({ schedule: { kind: "daily", times: ["07:00"], timezone: "UTC" }, execution: { prompt: "Keep going.", goalEnabled: true, goalTokenBudget: 300_000, permissionAutoAccept: true } }) },
  { ...DAILY, id: "sched-existing", task: task({ targetSessionId: "ses_target", schedule: { kind: "daily", times: ["10:00"], timezone: "UTC" } }), scopes: [{ id: "proj-app", label: "app" }, { id: "proj-docs", label: "docs" }] },
  { ...DAILY, id: "sched-mobile", mobile: true },
  { ...DAILY, id: "sched-rtl", direction: "rtl" },
  { ...DAILY, id: "sched-command", task: task({ schedule: { kind: "daily", times: ["09:00"], timezone: "UTC" }, execution: { prompt: "", useDefaults: true } }) },
];

export const scheduledTaskEditorStateOf = (id: string | null | undefined): ScheduledTaskEditorDialogState => (
  scheduledTaskEditorDialogStates.find((state) => state.id === id) ?? DAILY
);

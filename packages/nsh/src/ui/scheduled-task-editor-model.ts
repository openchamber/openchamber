import type { ScheduledTaskDraft } from "@/components/session/scheduledTaskEditorDraft";

import type { DraftDefaults, ScheduledTaskDraftSource, ScheduledTaskTargets } from "./scheduled-task-editor-sources";

const EMPTY_DRAFT = (defaults: DraftDefaults): ScheduledTaskDraft => ({
  sessionMode: "new",
  targetSessionId: "",
  name: "",
  enabled: true,
  schedule: { kind: "daily", times: ["09:00"], onceDate: "", onceTime: "09:00", weekdays: [], timezone: "UTC", cronExpression: "" },
  execution: {
    prompt: "",
    check: "",
    providerID: defaults.providerID,
    modelID: defaults.modelID,
    variant: defaults.variant,
    agent: defaults.agent,
    useDefaults: false,
    goalEnabled: false,
    goalTokenBudget: null,
    permissionAutoAccept: false,
  },
  runInWorktree: false,
  baseBranch: "",
  cleanupWorktree: true,
});

export const PLAIN_DRAFTS: ScheduledTaskDraftSource = {
  toDraft: (_task, defaults) => EMPTY_DRAFT(defaults),
  validate: () => null,
  buildPayload: () => ({}),
};

export type ScheduleKind = ScheduledTaskDraft["schedule"]["kind"];
export const NO_TARGETS: ScheduledTaskTargets = { known: [], eligible: [], load: "ready", retry: () => undefined };

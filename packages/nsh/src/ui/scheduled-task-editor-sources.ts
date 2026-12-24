import type { ScheduledTaskDraft } from "@/components/session/scheduledTaskEditorDraft";
import type { I18nKey, I18nParams } from "@/lib/i18n";
import type { Session } from "@/lib/opencode/model";
import type { ScheduledTask } from "@/lib/scheduledTasksApi";

import type { BranchSelectorState } from "./multirun-branch-selector";

type Translate = (key: I18nKey, params?: I18nParams) => string;
type TargetLoad = "loading" | "error" | "ready";

export type DraftDefaults = { providerID: string; modelID: string; variant: string; agent: string };

export type ScheduledTaskCronSource = {
  isValid: (expression: string) => { valid: boolean };
  nextRuns: (expression: string, timezone: string) => Date[];
  examples: ReadonlyArray<{ expression: string; labelKey: I18nKey }>;
};

export type ScheduledTaskDraftSource = {
  toDraft: (task: ScheduledTask | null, defaults: DraftDefaults) => ScheduledTaskDraft;
  validate: (draft: ScheduledTaskDraft, translate: Translate) => string | null;
  buildPayload: (draft: ScheduledTaskDraft) => Partial<ScheduledTask>;
};

export type ScheduledTaskTargets = {
  known: readonly Session[];
  eligible: readonly Session[];
  load: TargetLoad;
  retry: () => void;
};

export type ScheduledTaskEditorPlace = { open: () => boolean; projectId: () => string; projectPath: () => string | null };

export type ScheduledTaskEditorLiveData = {
  targets: () => ScheduledTaskTargets;
  branches: () => BranchSelectorState;
  rootBranch: () => Promise<string | null> | null;
};

export type ScheduledTaskEditorSources = {
  drafts?: ScheduledTaskDraftSource;
  cron?: ScheduledTaskCronSource;
  timezones?: readonly string[];
  connect?: (place: ScheduledTaskEditorPlace) => ScheduledTaskEditorLiveData;
};

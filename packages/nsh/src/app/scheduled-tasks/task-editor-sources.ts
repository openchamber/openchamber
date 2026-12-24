import { computed } from "nsh";

import { buildScheduledTaskPayload, toDraft, validateDraft } from "@/components/session/scheduledTaskEditorDraft";
import { useScheduledTaskTargets } from "@/components/session/useScheduledTaskTargets";
import { CRON_EXAMPLES, getNextRuns, isValidCronExpression } from "@/lib/cron";
import { canonicalizeTimezone } from "@/lib/timezones";
import { getRootBranch } from "@/lib/worktrees/worktreeStatus";

import { useHook } from "../../state/hooks/use-hook";
import type { ScheduledTaskEditorSources } from "../../ui/scheduled-task-editor-sources";
import { useProjectBranches } from "../git/project-branches";

const timezoneNames = globalThis.Intl?.supportedValuesOf?.("timeZone");
const timezones = timezoneNames ? [...new Set(timezoneNames.map(canonicalizeTimezone))] : undefined;

export const taskEditorSources: ScheduledTaskEditorSources = {
  drafts: { toDraft, validate: validateDraft, buildPayload: buildScheduledTaskPayload },
  cron: { isValid: isValidCronExpression, nextRuns: getNextRuns, examples: CRON_EXAMPLES },
  timezones,
  connect: ({ open, projectId, projectPath }) => ({
    targets: useHook(() => useScheduledTaskTargets({ open: open(), projectId: projectId() })),
    branches: useHook(() => useProjectBranches(projectPath())),
    rootBranch: computed(() => {
      const path = open() ? projectPath() : null;
      return path ? getRootBranch(path).catch(() => null) : null;
    }),
  }),
};

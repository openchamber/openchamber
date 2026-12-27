import { host, signal, View } from "nsh";

import type { ScheduledTaskDraft } from "@/components/session/scheduledTaskEditorDraft";
import type { ScheduledTask } from "@/lib/scheduledTasksApi";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSnippetsStore } from "@/stores/useSnippetsStore";
import { useUIStore } from "@/stores/useUIStore";

import { ScheduledTaskEditorDialog } from "../../src/ui/scheduled-task-editor-dialog";
import type { ScheduledTaskDraftSource, ScheduledTaskPromptData } from "../../src/ui/scheduled-task-editor-sources";
import { SCHEDULED_TASK_EDITOR_FRAME, SCHEDULED_TASK_PROJECT, scheduledTaskEditorStateOf } from "../../src/ui/scheduled-task-editor-dialog.states";
import { probe } from "../probe";

const draftOf = (task: ScheduledTask | null, defaults: { providerID: string; modelID: string; variant: string; agent: string }): ScheduledTaskDraft => ({
  id: task?.id,
  sessionMode: task?.targetSessionId ? "existing" : "new",
  targetSessionId: task?.targetSessionId ?? "",
  name: task?.name ?? "",
  enabled: task?.enabled ?? true,
  schedule: {
    kind: task?.schedule.kind ?? "daily",
    times: task?.schedule.times ?? ["09:00"],
    onceDate: task?.schedule.date ?? "2030-01-01",
    onceTime: task?.schedule.time ?? "09:00",
    weekdays: task?.schedule.weekdays ?? [1],
    timezone: task?.schedule.timezone ?? "UTC",
    cronExpression: task?.schedule.kind === "cron" ? task.schedule.cron ?? "" : "",
  },
  execution: {
    prompt: task?.execution.prompt ?? "",
    check: task?.execution.check ?? "",
    providerID: task?.execution.providerID || defaults.providerID,
    modelID: task?.execution.modelID || defaults.modelID,
    variant: task?.execution.variant ?? "",
    agent: task?.execution.agent ?? "",
    useDefaults: task?.execution.useDefaults === true,
    goalEnabled: task?.execution.goalEnabled === true,
    goalTokenBudget: task?.execution.goalTokenBudget ?? null,
    permissionAutoAccept: task?.execution.permissionAutoAccept === true,
  },
  runInWorktree: task?.runInWorktree === true,
  baseBranch: task?.baseBranch ?? "",
  cleanupWorktree: task?.cleanupWorktree !== false,
  state: task?.state,
});

const PROMPT_DATA: ScheduledTaskPromptData = {
  commands: () => ({ commandsWithMetadata: [{ name: "review", description: "Review changes" }, { name: "pr-review" }, { name: "deploy" }] }),
  mentions: () => ({ subagents: [{ name: "explore", displayName: "Explore" }, { name: "general", displayName: "General" }] }),
};

export function ScheduledTaskEditorDialogFixture() {
  const state = scheduledTaskEditorStateOf(String(host.params.state ?? ""));
  useProjectsStore.setState({ projects: [SCHEDULED_TASK_PROJECT] });
  useUIStore.setState({ isMobile: state.mobile });
  useSnippetsStore.setState({
    snippets: [{ name: "release-note", aliases: [], content: "Write the note.", filePath: "/s/release-note.md", source: "project" }],
    loadSnippets: async () => true,
  });
  const open = signal(true);
  const saved = probe(`${state.id}-saved`);
  const closed = probe(`${state.id}-closed`);
  const drafts: ScheduledTaskDraftSource = {
    toDraft: draftOf,
    validate: (draft) => (draft.name.trim() ? null : "Name is required"),
    buildPayload: (draft) => ({ name: draft.name, enabled: draft.enabled }),
  };
  return (
    <View testID="fixture" class="self-start bg-background text-foreground" style={{ ...SCHEDULED_TASK_EDITOR_FRAME, direction: state.direction }}>
      <ScheduledTaskEditorDialog
        testID={state.id}
        open={open()}
        task={state.task}
        projectId={SCHEDULED_TASK_PROJECT.id}
        scopes={state.scopes}
        drafts={drafts}
        cron={{ isValid: (expression) => ({ valid: expression.trim().split(/\s+/).length === 5 }), nextRuns: () => [], examples: [] }}
        isGitRepository={() => true}
        prompt={PROMPT_DATA}
        onOpenChange={(next) => {
          if (!next) closed();
          open.set(next);
        }}
        onSave={async () => {
          saved();
        }}
      />
    </View>
  );
}

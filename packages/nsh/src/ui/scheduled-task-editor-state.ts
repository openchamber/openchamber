import { effect, signal } from "nsh";

import type { ScheduledTaskDraft } from "@/components/session/scheduledTaskEditorDraft";
import { listModelVariantIds, type ModelVariantSource } from "@/lib/modelVariants";
import { canonicalizeTimezone } from "@/lib/timezones";
import { useConfigStore } from "@/stores/useConfigStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";

import { t, translate } from "../lib/i18n";
import { select as selectStore } from "../state/bind";
import type { ScheduledTaskEditorDialogProps } from "./scheduled-task-editor-dialog";
import { PLAIN_DRAFTS } from "./scheduled-task-editor-model";
import type { DraftDefaults } from "./scheduled-task-editor-sources";
import { promptFieldHeight } from "./scheduled-task-prompt-field";
import { createPromptLists } from "./scheduled-task-prompt-lists";
import { FALLBACK_TIMEZONES } from "./scheduled-task-schedule-fields";
import { toast } from "./toast";

export function createTaskEditor(props: ScheduledTaskEditorDialogProps) {
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  const providers = selectStore(useConfigStore, (state) => state.providers);
  const defaults = selectStore(
    useConfigStore,
    (state): DraftDefaults => ({
      providerID: state.currentProviderId,
      modelID: state.currentModelId,
      variant: state.currentVariant || "",
      agent: state.currentAgentName || "",
    }),
    (a, b) => a.providerID === b.providerID && a.modelID === b.modelID && a.variant === b.variant && a.agent === b.agent,
  );
  const isMobile = selectStore(useUIStore, (state) => state.isMobile);
  const timeFormat = selectStore(useUIStore, (state) => state.timeFormatPreference);
  const weekStart = selectStore(useUIStore, (state) => state.weekStartPreference);

  const drafts = () => props.drafts ?? PLAIN_DRAFTS;
  const projectId = signal(props.projectId);
  const draft = signal<ScheduledTaskDraft>(drafts().toDraft(props.task, defaults()));
  const saving = signal(false);
  const promptHeight = promptFieldHeight(() => props.open);

  const projectPath = selectStore(useProjectsStore, (state) => state.projects.find((entry) => entry.id === projectId())?.path ?? null);
  const live = props.connect?.({ open: () => props.open, projectId, projectPath });
  const isGitRepositoryAt = (path: string | null) => (live ? live.branches().isGitRepository ?? undefined : props.isGitRepository?.(path));
  const update = (change: (prev: ScheduledTaskDraft) => ScheduledTaskDraft) => draft.set(change(draft()));
  const promptLists = createPromptLists({
    value: () => draft().execution.prompt,
    setValue: (prompt) => update((prev) => ({ ...prev, execution: { ...prev.execution, prompt } })),
    data: () => live?.prompt ?? props.prompt,
    testID: part("prompt"),
  });

  effect(() => {
    if (props.open) projectId.set(props.projectId);
  });

  effect(() => {
    if (!props.open) return;
    const state = useConfigStore.getState();
    void state.loadProviders({ source: "scheduledTaskEditor" });
    void state.loadAgents({ source: "scheduledTaskEditor" });
  });

  effect(() => {
    if (!props.open) return;
    draft.set(drafts().toDraft(props.task, defaults()));
    promptLists.close();
  });

  const variantOptions = () => {
    const execution = draft().execution;
    const provider = providers().find((item) => item.id === execution.providerID);
    const model: { variants?: ModelVariantSource } | undefined = provider?.models?.find((item) => item.id === execution.modelID);
    return listModelVariantIds(model?.variants);
  };

  effect(() => {
    if (variantOptions().length > 0 || !draft().execution.variant) return;
    update((prev) => ({ ...prev, execution: { ...prev.execution, variant: "" } }));
  });

  const toggleWeekday = (weekday: number, nextChecked: boolean) => update((prev) => {
    const current = new Set(prev.schedule.weekdays);
    if (nextChecked) current.add(weekday);
    else current.delete(weekday);
    return { ...prev, schedule: { ...prev.schedule, weekdays: Array.from(current).sort((a, b) => a - b) } };
  });

  const updateTimeAt = (index: number, value: string) => update((prev) => {
    const next = prev.schedule.times.slice();
    next[index] = value;
    return { ...prev, schedule: { ...prev.schedule, times: next } };
  });

  const removeTimeAt = (index: number) => update((prev) => {
    const next = prev.schedule.times.filter((_, idx) => idx !== index);
    return { ...prev, schedule: { ...prev.schedule, times: next.length > 0 ? next : ["09:00"] } };
  });

  const addTime = () => update((prev) => ({ ...prev, schedule: { ...prev.schedule, times: [...prev.schedule.times, "12:00"] } }));

  const setTimezone = (timezone: string) => update((prev) => ({ ...prev, schedule: { ...prev.schedule, timezone } }));

  const handleSubmit = async () => {
    const current = draft();
    const source = drafts();
    const validationError = source.validate(current, translate);
    if (validationError) {
      toast.error(validationError);
      return;
    }
    const payload = source.buildPayload(current);
    if (current.state && current.sessionMode === "new") payload.state = current.state;
    if (current.sessionMode === "new" && isGitRepositoryAt(projectPath()) === false) payload.runInWorktree = false;
    saving.set(true);
    try {
      await props.onSave(payload, projectId());
      props.onOpenChange(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("sessions.scheduledTasks.editor.toast.saveFailed"));
    } finally {
      saving.set(false);
    }
  };

  const changeProject = (nextProjectId: string) => {
    if (nextProjectId === projectId()) return;
    projectId.set(nextProjectId);
    update((prev) => ({ ...prev, targetSessionId: "", baseBranch: "" }));
  };

  const timezones = () => props.timezones ?? FALLBACK_TIMEZONES.map(canonicalizeTimezone);

  return {
    timeFormat, weekStart, draft, live, projectId, variantOptions, part, update, timezones, setTimezone, toggleWeekday, updateTimeAt,
    removeTimeAt, addTime, changeProject, isMobile, projectPath, isGitRepositoryAt, promptLists,
    promptHeight, saving, handleSubmit,
  };
}

export type TaskEditor = ReturnType<typeof createTaskEditor>;

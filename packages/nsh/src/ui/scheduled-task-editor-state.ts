import { effect, signal } from "nsh";

import type { ScheduledTaskDraft } from "@/components/session/scheduledTaskEditorDraft";
import { listModelVariantIds, type ModelVariantSource } from "@/lib/modelVariants";
import { canonicalizeTimezone } from "@/lib/timezones";
import { useConfigStore } from "@/stores/useConfigStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";
import type { Snippet } from "@/types/snippet";

import { t, translate } from "../lib/i18n";
import { select as selectStore } from "../state/bind";
import type { CommandInfo } from "./command-autocomplete";
import type { ScheduledTaskEditorDialogProps } from "./scheduled-task-editor-dialog";
import { PLAIN_DRAFTS } from "./scheduled-task-editor-model";
import type { DraftDefaults } from "./scheduled-task-editor-sources";
import { promptFieldHeight } from "./scheduled-task-prompt-field";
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
  const showFileMention = signal(false);
  const mentionQuery = signal("");
  const showCommandAutocomplete = signal(false);
  const commandQuery = signal("");
  const showSnippetAutocomplete = signal(false);
  const snippetQuery = signal("");
  const promptHeight = promptFieldHeight(() => props.open);

  const projectPath = selectStore(useProjectsStore, (state) => state.projects.find((entry) => entry.id === projectId())?.path ?? null);
  const live = props.connect?.({ open: () => props.open, projectId, projectPath });
  const isGitRepositoryAt = (path: string | null) => (live ? live.branches().isGitRepository ?? undefined : props.isGitRepository?.(path));
  const update = (change: (prev: ScheduledTaskDraft) => ScheduledTaskDraft) => draft.set(change(draft()));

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
    showCommandAutocomplete.set(false);
    showFileMention.set(false);
    commandQuery.set("");
    mentionQuery.set("");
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

  const updateAutocompleteState = (value: string, cursorPosition: number) => {
    if (value.startsWith("/")) {
      const firstSpace = value.indexOf(" ");
      const firstNewline = value.indexOf("\n");
      const commandEnd = Math.min(firstSpace === -1 ? value.length : firstSpace, firstNewline === -1 ? value.length : firstNewline);
      if (cursorPosition <= commandEnd && firstSpace === -1) {
        commandQuery.set(value.substring(1, commandEnd));
        showCommandAutocomplete.set(true);
        showFileMention.set(false);
        showSnippetAutocomplete.set(false);
        return;
      }
    }
    showCommandAutocomplete.set(false);

    const textBeforeCursor = value.substring(0, cursorPosition);
    const lastHashSymbol = textBeforeCursor.lastIndexOf("#");
    if (lastHashSymbol !== -1) {
      const charBefore = lastHashSymbol > 0 ? textBeforeCursor[lastHashSymbol - 1] : null;
      const textAfterHash = textBeforeCursor.substring(lastHashSymbol + 1);
      const isWordBoundary = !charBefore || /\s/.test(charBefore);
      if (isWordBoundary && !textAfterHash.includes(" ") && !textAfterHash.includes("\n")) {
        snippetQuery.set(textAfterHash);
        showSnippetAutocomplete.set(true);
        showFileMention.set(false);
        return;
      }
    }
    showSnippetAutocomplete.set(false);

    const lastAtSymbol = textBeforeCursor.lastIndexOf("@");
    if (lastAtSymbol !== -1) {
      const charBefore = lastAtSymbol > 0 ? textBeforeCursor[lastAtSymbol - 1] : null;
      const textAfterAt = textBeforeCursor.substring(lastAtSymbol + 1);
      const isWordBoundary = !charBefore || /\s/.test(charBefore);
      if (isWordBoundary && !textAfterAt.includes(" ") && !textAfterAt.includes("\n")) {
        mentionQuery.set(textAfterAt);
        showFileMention.set(true);
      } else {
        showFileMention.set(false);
      }
      return;
    }
    showFileMention.set(false);
  };

  const setPromptValue = (prompt: string) => update((prev) => ({ ...prev, execution: { ...prev.execution, prompt } }));

  const insertAt = (symbol: "@" | "#", inserted: string) => {
    const promptValue = draft().execution.prompt;
    const cursorPosition = promptValue.length;
    const textBeforeCursor = promptValue.substring(0, cursorPosition);
    const lastSymbol = textBeforeCursor.lastIndexOf(symbol);
    const startIndex = lastSymbol !== -1 ? lastSymbol : cursorPosition;
    const nextPrompt = `${promptValue.substring(0, startIndex)}${symbol}${inserted} ${promptValue.substring(cursorPosition)}`;
    setPromptValue(nextPrompt);
    updateAutocompleteState(nextPrompt, startIndex + inserted.length + 2);
  };

  const handleFileSelect = (file: { name: string; path: string; relativePath?: string }) => {
    const mentionPath = file.relativePath && file.relativePath.trim().length > 0 ? file.relativePath.trim() : (file.path || file.name);
    showFileMention.set(false);
    mentionQuery.set("");
    insertAt("@", mentionPath);
  };

  const handleAgentSelect = (agentName: string) => {
    showFileMention.set(false);
    mentionQuery.set("");
    insertAt("@", agentName);
  };

  const handleCommandSelect = (command: CommandInfo) => {
    const nextPrompt = `/${command.name} `;
    setPromptValue(nextPrompt);
    showCommandAutocomplete.set(false);
    commandQuery.set("");
    showSnippetAutocomplete.set(false);
    updateAutocompleteState(nextPrompt, nextPrompt.length);
  };

  const handleSnippetSelect = (_snippet: Snippet, trigger: string) => {
    showSnippetAutocomplete.set(false);
    snippetQuery.set("");
    insertAt("#", trigger);
  };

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
    removeTimeAt, addTime, changeProject, isMobile, projectPath, isGitRepositoryAt, setPromptValue, updateAutocompleteState,
    promptHeight, showCommandAutocomplete, commandQuery, handleCommandSelect, showFileMention, mentionQuery, handleFileSelect,
    handleAgentSelect, showSnippetAutocomplete, snippetQuery, handleSnippetSelect, saving, handleSubmit,
  };
}

export type TaskEditor = ReturnType<typeof createTaskEditor>;

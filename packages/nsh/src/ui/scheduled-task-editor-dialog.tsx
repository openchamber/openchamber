import { effect, signal, Text, View, windowSize } from "nsh";
import type { JSX } from "nsh";

import { isPrimaryMode } from "@/components/chat/mobileControlsUtils";
import type { ScheduledTaskDraft } from "@/components/session/scheduledTaskEditorDraft";
import type { I18nKey, I18nParams } from "@/lib/i18n";
import { listModelVariantIds, type ModelVariantSource } from "@/lib/modelVariants";
import type { Session } from "@/lib/opencode/model";
import type { ScheduledTask } from "@/lib/scheduledTasksApi";
import { canonicalizeTimezone } from "@/lib/timezones";
import { useConfigStore } from "@/stores/useConfigStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";
import type { Snippet } from "@/types/snippet";

import { currentIntlLocale, t, translate } from "../lib/i18n";
import { DateTimeFormat } from "../lib/i18n/intl";
import { select as selectStore } from "../state/bind";
import { CommandAutocomplete, type CommandInfo } from "./command-autocomplete";
import { AgentSelector } from "./commands-agent-selector";
import { Button } from "./button";
import { Checkbox } from "./checkbox";
import { cx } from "./class-names";
import { calendarPreferences } from "./date-time/calendar-preferences";
import { DatePicker, TimePill } from "./date-time/date-time";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "./dialog/dialog";
import { FileMentionAutocomplete } from "./file-mention-autocomplete";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { MobileOverlayPanel } from "./mobile-overlay-panel/mobile-overlay-panel";
import { ModelSelector } from "./model-selector";
import { BranchSelector } from "./multirun-branch-selector";
import { NumberInput } from "./number-input/number-input";
import { FieldLabel, ScheduledTaskCheckField } from "./scheduled-task-editor-fields";
import { ScheduledTaskTargetPicker } from "./scheduled-task-target-picker";
import { ScrollableOverlay } from "./scrollable-overlay";
import { Select } from "./select";
import type { SelectOption } from "./select";
import { SettingsStackedField } from "./settings-section";
import { SnippetAutocomplete } from "./snippet-autocomplete";
import { Textarea } from "./textarea";
import { toast } from "./toast";
import { TooltipContent } from "./tooltip";

type Translate = (key: I18nKey, params?: I18nParams) => string;
type DraftDefaults = { providerID: string; modelID: string; variant: string; agent: string };
type ScheduleKind = ScheduledTaskDraft["schedule"]["kind"];
type TargetLoad = "loading" | "error" | "ready";

export type ScheduledTaskScopeOption = { id: string; label: JSX.Element; title?: string };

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

export type ScheduledTaskEditorDialogProps = {
  open: boolean;
  task: ScheduledTask | null;
  projectId: string;
  scopes: ScheduledTaskScopeOption[];
  onOpenChange: (open: boolean) => void;
  onSave: (draft: Partial<ScheduledTask>, projectId: string) => Promise<void>;
  drafts?: ScheduledTaskDraftSource;
  cron?: ScheduledTaskCronSource;
  targetsOf?: (projectId: string) => ScheduledTaskTargets;
  isGitRepository?: (projectPath: string | null) => boolean | undefined;
  timezones?: readonly string[];
  testID?: string;
};

const EDITOR_TOGGLE_BUTTON_CLASS = "h-6 w-6 items-center justify-center text-foreground shrink-0";
const META = "text-[12.5px] leading-[18px]";
const MICRO = "text-[12px] leading-[17px]";
const AUTOCOMPLETE_STYLE = { left: 0, top: "auto", bottom: "100%", marginBottom: 6, maxWidth: "100%" } as const;

const FALLBACK_TIMEZONES = [
  "UTC",
  "Europe/Kyiv",
  "Europe/London",
  "Europe/Berlin",
  "America/New_York",
  "America/Los_Angeles",
  "Asia/Tokyo",
];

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

const PLAIN_DRAFTS: ScheduledTaskDraftSource = {
  toDraft: (_task, defaults) => EMPTY_DRAFT(defaults),
  validate: () => null,
  buildPayload: () => ({}),
};

const NO_TARGETS: ScheduledTaskTargets = { known: [], eligible: [], load: "ready", retry: () => undefined };

function TimezoneSelect(props: { value: string; options: readonly string[]; onChange: (timezone: string) => void; testID?: string }) {
  const options = (): SelectOption[] => props.options.map((timezone) => ({ value: timezone, title: timezone }));
  return (
    <Select
      testID={props.testID}
      label={t("sessions.scheduledTasks.editor.timezone.label")}
      options={options()}
      value={props.value}
      onValueChange={props.onChange}
      fitContent
      triggerClass="w-fit max-w-full"
    />
  );
}

function CronScheduleSection(props: {
  draft: ScheduledTaskDraft;
  update: (change: (prev: ScheduledTaskDraft) => ScheduledTaskDraft) => void;
  cron?: ScheduledTaskCronSource;
  timezones: readonly string[];
  testID?: string;
}) {
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  const setCron = (cronExpression: string) => props.update((prev) => ({ ...prev, schedule: { ...prev.schedule, cronExpression } }));
  return () => {
    const cronExpression = props.draft.schedule.cronExpression;
    const timezone = props.draft.schedule.timezone;
    const validation = cronExpression.trim() && props.cron ? props.cron.isValid(cronExpression) : null;
    const nextRuns = validation?.valid && props.cron ? props.cron.nextRuns(cronExpression, timezone) : [];
    const format = new DateTimeFormat(currentIntlLocale(), { timeZone: timezone, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    return (
      <View class="flex-col gap-3">
        <View class="flex-col gap-1">
          <FieldLabel required>{t("sessions.scheduledTasks.editor.cronExpression.label")}</FieldLabel>
          <Input
            testID={part("cron")}
            value={cronExpression}
            onChange={setCron}
            label={t("sessions.scheduledTasks.editor.cronExpression.label")}
            placeholder={t("sessions.scheduledTasks.editor.cronExpression.placeholder")}
            class="w-full max-w-xs"
            inputClass="font-mono"
          />
          {validation && !validation.valid ? (
            <Text testID={part("cron-invalid")} class={cx(MICRO, "text-destructive")}>{t("sessions.scheduledTasks.editor.validation.cronInvalid")}</Text>
          ) : null}
        </View>
        {nextRuns.length > 0 ? (
          <View class="flex-col gap-1">
            <Text class={cx(META, "text-muted-foreground")}>{t("sessions.scheduledTasks.editor.cronExpression.nextRuns")}</Text>
            <Text class={cx(MICRO, "text-foreground")}>{nextRuns.map((date) => format.format(date)).join(", ")}</Text>
          </View>
        ) : null}
        <View class="flex-col gap-1">
          <Text class={cx(META, "text-muted-foreground")}>{t("sessions.scheduledTasks.editor.cronExpression.examples")}</Text>
          <View class="flex-row flex-wrap gap-1.5">
            {(props.cron?.examples ?? []).map((example) => (
              <View
                testID={part(`example-${example.expression.replace(/[^0-9a-z]+/gi, "-")}`)}
                role="button"
                focusable
                onPress={() => setCron(example.expression)}
                class="flex-row items-center gap-1.5 rounded-md border border-border px-2 py-1 hover:bg-interactive-hover"
              >
                <Text class={cx(MICRO, "font-mono text-foreground")}>{example.expression}</Text>
                <Text class={cx(MICRO, "text-muted-foreground")}>{translate(example.labelKey)}</Text>
              </View>
            ))}
          </View>
        </View>
        <View class="flex-col gap-1">
          <FieldLabel>{t("sessions.scheduledTasks.editor.timezone.label")}</FieldLabel>
          <TimezoneSelect
            testID={part("timezone")}
            value={timezone}
            options={props.timezones}
            onChange={(next) => props.update((prev) => ({ ...prev, schedule: { ...prev.schedule, timezone: next } }))}
          />
        </View>
      </View>
    );
  };
}

function CheckRow(props: { checked: boolean; onChange: (checked: boolean) => void; label: string; ariaLabel?: string; testID?: string }) {
  return (
    <View class="flex-row items-center gap-2 self-start">
      <Checkbox testID={props.testID} checked={props.checked} onChange={props.onChange} ariaLabel={props.ariaLabel ?? props.label} />
      <Text class={META} onPress={() => props.onChange(!props.checked)}>{props.label}</Text>
    </View>
  );
}

export function ScheduledTaskEditorDialog(props: ScheduledTaskEditorDialogProps) {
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

  const projectPath = selectStore(useProjectsStore, (state) => state.projects.find((entry) => entry.id === projectId())?.path ?? null);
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
    if (current.sessionMode === "new" && props.isGitRepository?.(projectPath()) === false) payload.runInWorktree = false;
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

  const timePill = (value: string, onChange: (next: string) => void, testID?: string) => (
    <TimePill
      testID={testID}
      value={value}
      use24Hour={calendarPreferences({ locale: currentIntlLocale(), timeFormat: timeFormat(), weekStart: weekStart() }).use24Hour}
      hourAriaLabel={t("sessions.scheduledTasks.editor.time.hourAria")}
      minuteAriaLabel={t("sessions.scheduledTasks.editor.time.minuteAria")}
      periodAriaLabel={t("sessions.scheduledTasks.editor.time.periodAria")}
      amLabel={t("sessions.scheduledTasks.editor.time.period.am")}
      pmLabel={t("sessions.scheduledTasks.editor.time.period.pm")}
      onChange={onChange}
    />
  );

  const scheduleKindLabel = (kind: ScheduleKind) => {
    if (kind === "daily") return t("sessions.scheduledTasks.editor.scheduleType.daily");
    if (kind === "weekly") return t("sessions.scheduledTasks.editor.scheduleType.weekly");
    if (kind === "cron") return t("sessions.scheduledTasks.editor.scheduleType.cron");
    return t("sessions.scheduledTasks.editor.scheduleType.once");
  };

  const scheduleKinds: ScheduleKind[] = ["daily", "weekly", "once", "cron"];
  const isScheduleKind = (value: string): value is ScheduleKind => scheduleKinds.some((kind) => kind === value);

  const formBody = (): JSX.Element => {
    const current = draft();
    const { schedule, execution } = current;
    const targets = props.targetsOf?.(projectId()) ?? NO_TARGETS;
    const variants = variantOptions();
    const hasVariantOptions = variants.length > 0;
    const selectedVariantValue = !hasVariantOptions || !execution.variant || !variants.includes(execution.variant) ? "__default" : execution.variant;
    const path = projectPath();
    const isGitRepository = props.isGitRepository?.(path);
    const weekdays = calendarPreferences({ locale: currentIntlLocale(), timeFormat: timeFormat(), weekStart: weekStart() }).weekdays;

    let scheduleFields: JSX.Element;
    if (schedule.kind === "cron") {
      scheduleFields = <CronScheduleSection testID={props.testID} draft={current} update={update} cron={props.cron} timezones={timezones()} />;
    } else if (schedule.kind === "once") {
      scheduleFields = (
        <View class="flex-col gap-x-4 gap-y-3 sm:flex-row">
          <View class="flex-col gap-1 sm:flex-1">
            <FieldLabel>{t("sessions.scheduledTasks.editor.date.label")}</FieldLabel>
            <DatePicker
              testID={part("date")}
              value={schedule.onceDate}
              onChange={(onceDate: string) => update((prev) => ({ ...prev, schedule: { ...prev.schedule, onceDate } }))}
              placeholder={t("sessions.scheduledTasks.editor.date.placeholder")}
              disablePast
              timeFormat={timeFormat()}
              weekStart={weekStart()}
            />
          </View>
          <View class="min-w-0 flex-col gap-1 sm:flex-1">
            <FieldLabel>{t("sessions.scheduledTasks.editor.time.label")}</FieldLabel>
            {timePill(schedule.onceTime, (onceTime) => update((prev) => ({ ...prev, schedule: { ...prev.schedule, onceTime } })), part("once-time"))}
            <View class="mt-2 flex-col gap-1">
              <FieldLabel>{t("sessions.scheduledTasks.editor.timezone.label")}</FieldLabel>
              <TimezoneSelect testID={part("timezone")} value={schedule.timezone} options={timezones()} onChange={setTimezone} />
            </View>
          </View>
        </View>
      );
    } else {
      scheduleFields = (
        <View class="flex-col gap-x-4 gap-y-3 sm:flex-row sm:flex-wrap">
          {schedule.kind === "weekly" ? (
            <View testID={part("weekdays")} class="w-full flex-col gap-1">
              <FieldLabel>{t("sessions.scheduledTasks.editor.weekdays.label")}</FieldLabel>
              <View class="flex-row flex-wrap gap-x-3 gap-y-2">
                {weekdays.map((weekday) => {
                  const checked = schedule.weekdays.includes(weekday.value);
                  return (
                    <View class={cx("group flex-row items-center gap-1.5 px-0.5 py-0.5", checked ? "text-foreground" : "text-muted-foreground")}>
                      <Checkbox
                        testID={part(`weekday-${weekday.value}`)}
                        checked={checked}
                        onChange={(next: boolean) => toggleWeekday(weekday.value, next)}
                        ariaLabel={weekday.label}
                      />
                      <Text class={cx(META, "group-hover:text-foreground")} onPress={() => toggleWeekday(weekday.value, !checked)}>{weekday.label}</Text>
                    </View>
                  );
                })}
              </View>
            </View>
          ) : null}
          <View class="flex-col gap-2 sm:flex-1">
            <FieldLabel>{t("sessions.scheduledTasks.editor.times.label")}</FieldLabel>
            <View class="flex-col gap-2">
              {schedule.times.map((time, index) => (
                <View class="flex-row items-center gap-2">
                  {timePill(time, (next) => updateTimeAt(index, next), part(`time-${index}`))}
                  {schedule.times.length > 1 ? (
                    <Button
                      testID={part(`time-${index}-remove`)}
                      size="icon"
                      variant="ghost"
                      onPress={() => removeTimeAt(index)}
                      accessibilityLabel={t("sessions.scheduledTasks.editor.times.removeAria")}
                    >
                      <Icon name="close" class="h-4 w-4" />
                    </Button>
                  ) : null}
                </View>
              ))}
            </View>
            <View class="flex-row">
              <Button testID={part("add-time")} size="sm" variant="outline" onPress={addTime}>
                <Icon name="add" class="me-1 h-4 w-4" />
                <Text>{t("sessions.scheduledTasks.editor.times.add")}</Text>
              </Button>
            </View>
          </View>
          <View class="flex-col gap-1 sm:flex-1">
            <FieldLabel>{t("sessions.scheduledTasks.editor.timezone.label")}</FieldLabel>
            <TimezoneSelect testID={part("timezone")} value={schedule.timezone} options={timezones()} onChange={setTimezone} />
          </View>
        </View>
      );
    }

    return (
      <View testID={part("form")} class="flex-col gap-5">
        {props.scopes.length > 1 ? (
          <SettingsStackedField label={t("sessions.scheduledTasks.dialog.project.label")}>
            <Select
              testID={part("project")}
              label={t("sessions.scheduledTasks.dialog.project.label")}
              options={props.scopes.map((scope) => ({ value: scope.id, title: scope.title ?? scope.id }))}
              renderOption={(option) => props.scopes.find((scope) => scope.id === option.value)?.label ?? null}
              renderValue={(option) => (option ? props.scopes.find((scope) => scope.id === option.value)?.label ?? null : null)}
              value={projectId()}
              onValueChange={changeProject}
            />
          </SettingsStackedField>
        ) : null}
        <SettingsStackedField label={t("sessions.scheduledTasks.editor.sessionMode")}>
          <Select
            testID={part("session-mode")}
            label={t("sessions.scheduledTasks.editor.sessionMode")}
            options={[
              { value: "new", title: t("sessions.scheduledTasks.editor.newSession") },
              { value: "existing", title: t("sessions.scheduledTasks.editor.existingSession") },
            ]}
            value={current.sessionMode}
            onValueChange={(value: string) => update((prev) => ({ ...prev, sessionMode: value === "existing" ? "existing" : "new" }))}
          />
        </SettingsStackedField>
        {current.sessionMode === "existing" ? (
          <SettingsStackedField label={t("sessions.scheduledTasks.editor.targetSession")} info={t("sessions.scheduledTasks.editor.targetHint")}>
            <ScheduledTaskTargetPicker
              value={current.targetSessionId}
              eligible={targets.eligible}
              known={targets.known}
              load={targets.load}
              isMobile={isMobile()}
              onSelect={(targetSessionId: string) => update((prev) => ({ ...prev, targetSessionId }))}
            />
            {targets.load === "error" ? (
              <View testID={part("target-error")} class="flex-row items-center gap-2 text-muted-foreground">
                <Text class={META}>{t("sessions.scheduledTasks.editor.targetLoadFailed")}</Text>
                <Button testID={part("target-retry")} variant="ghost" size="xs" onPress={targets.retry}>
                  <Text>{t("sessions.scheduledTasks.editor.targetRetry")}</Text>
                </Button>
              </View>
            ) : null}
          </SettingsStackedField>
        ) : null}
        <View class="flex-col gap-x-4 gap-y-3 sm:flex-row">
          <View class="flex-col gap-1 sm:flex-1">
            <FieldLabel required>{t("sessions.scheduledTasks.editor.taskName.label")}</FieldLabel>
            <Input
              testID={part("name")}
              value={current.name}
              onChange={(name: string) => update((prev) => ({ ...prev, name: name.slice(0, 80) }))}
              label={t("sessions.scheduledTasks.editor.taskName.label")}
              placeholder={t("sessions.scheduledTasks.editor.taskName.placeholder")}
              class="w-full sm:max-w-[220px]"
            />
          </View>
          <View class="flex-col gap-1 sm:flex-1">
            <FieldLabel>{t("sessions.scheduledTasks.editor.scheduleType.label")}</FieldLabel>
            <Select
              testID={part("schedule-kind")}
              label={t("sessions.scheduledTasks.editor.scheduleType.label")}
              options={scheduleKinds.map((kind) => ({ value: kind, title: scheduleKindLabel(kind) }))}
              value={schedule.kind}
              fitContent
              triggerClass="w-fit max-w-full"
              onValueChange={(value: string) => {
                if (!isScheduleKind(value)) return;
                update((prev) => ({
                  ...prev,
                  schedule: {
                    ...prev.schedule,
                    kind: value,
                    cronExpression: value === "cron" && !prev.schedule.cronExpression ? "0 * * * *" : prev.schedule.cronExpression,
                  },
                }));
              }}
            />
          </View>
        </View>

        {scheduleFields}

        {current.sessionMode === "new" && path?.trim() ? (
          <View testID={part("worktree")} class="flex-col gap-1">
            <CheckRow
              testID={part("worktree-toggle")}
              checked={current.runInWorktree}
              onChange={(runInWorktree) => update((prev) => ({ ...prev, runInWorktree }))}
              label={t("sessions.scheduledTasks.editor.worktree.label")}
            />
            <Text class={cx(META, "text-muted-foreground")}>{t("sessions.scheduledTasks.editor.worktree.hint")}</Text>
            {current.runInWorktree ? (
              <View class="flex-col gap-1">
                <View class="flex-col gap-1">
                  <FieldLabel>{t("sessions.scheduledTasks.editor.worktree.baseBranch.label")}</FieldLabel>
                  <BranchSelector
                    directory={path}
                    value={current.baseBranch}
                    onChange={(branch: string) => update((prev) => ({ ...prev, baseBranch: branch }))}
                    class="w-fit"
                  />
                  {isGitRepository === false ? (
                    <Text class={cx(META, "text-muted-foreground")}>{t("sessions.scheduledTasks.editor.worktree.notRepo")}</Text>
                  ) : null}
                </View>
                <CheckRow
                  testID={part("cleanup-toggle")}
                  checked={current.cleanupWorktree}
                  onChange={(cleanupWorktree) => update((prev) => ({ ...prev, cleanupWorktree }))}
                  label={t("sessions.scheduledTasks.editor.worktree.cleanup.label")}
                />
                <Text class={cx(META, "text-muted-foreground")}>
                  {current.cleanupWorktree
                    ? t("sessions.scheduledTasks.editor.worktree.cleanup.hint")
                    : t("sessions.scheduledTasks.editor.worktree.cleanup.keepHint")}
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}

        <CheckRow
          testID={part("use-defaults")}
          checked={execution.useDefaults}
          onChange={(useDefaults) => update((prev) => ({ ...prev, execution: { ...prev.execution, useDefaults } }))}
          label={t("sessions.scheduledTasks.editor.useDefaults.label")}
        />

        {execution.useDefaults ? (
          <Text testID={part("defaults-hint")} class={cx(META, "text-muted-foreground")}>
            {current.sessionMode === "existing" ? t("sessions.scheduledTasks.editor.targetHint") : t("sessions.scheduledTasks.editor.useDefaults.hint")}
          </Text>
        ) : (
          <View class="flex-col gap-5">
            <View class="flex-col gap-x-4 gap-y-3 sm:flex-row">
              <View class="min-w-0 flex-col gap-1 sm:flex-1">
                <FieldLabel required>{t("sessions.scheduledTasks.editor.model.label")}</FieldLabel>
                <ModelSelector
                  providerId={execution.providerID}
                  modelId={execution.modelID}
                  onChange={(providerID: string, modelID: string) => update((prev) => ({
                    ...prev,
                    execution: { ...prev.execution, providerID, modelID, variant: "" },
                  }))}
                />
              </View>
              <View class="min-w-0 flex-col gap-1 sm:flex-1">
                <FieldLabel>{t("sessions.scheduledTasks.editor.thinkingLevel.label")}</FieldLabel>
                <Select
                  testID={part("variant")}
                  label={t("sessions.scheduledTasks.editor.thinkingLevel.label")}
                  options={[
                    { value: "__default", title: t("sessions.scheduledTasks.editor.thinkingLevel.default") },
                    ...variants.map((variant) => ({ value: variant, title: variant })),
                  ]}
                  value={selectedVariantValue}
                  disabled={!hasVariantOptions}
                  fitContent
                  triggerClass="w-fit max-w-full"
                  onValueChange={(value: string) => update((prev) => ({
                    ...prev,
                    execution: { ...prev.execution, variant: value === "__default" ? "" : value },
                  }))}
                />
              </View>
            </View>
            <View class="min-w-0 flex-col gap-1">
              <FieldLabel>{t("sessions.scheduledTasks.editor.agent.label")}</FieldLabel>
              <AgentSelector
                agentName={execution.agent}
                filter={(agent: { mode?: string }) => isPrimaryMode(agent.mode)}
                onChange={(agent: string) => update((prev) => ({ ...prev, execution: { ...prev.execution, agent } }))}
              />
            </View>
          </View>
        )}

        <ScheduledTaskCheckField
          value={execution.check}
          onChange={(check: string) => update((prev) => ({ ...prev, execution: { ...prev.execution, check } }))}
        />

        <View class="flex-col gap-1">
          <FieldLabel required>{t("sessions.scheduledTasks.editor.prompt.label")}</FieldLabel>
          <View class="relative">
            <Textarea
              testID={part("prompt")}
              value={execution.prompt}
              onChange={(nextPrompt: string) => {
                setPromptValue(nextPrompt);
                updateAutocompleteState(nextPrompt, nextPrompt.length);
              }}
              accessibilityLabel={t("sessions.scheduledTasks.editor.prompt.label")}
              placeholder={t("sessions.scheduledTasks.editor.prompt.placeholder")}
              class={cx(META, "min-h-[120px] max-h-[300px]")}
            />
            {showCommandAutocomplete() ? (
              <CommandAutocomplete
                searchQuery={commandQuery()}
                onCommandSelect={handleCommandSelect}
                onClose={() => showCommandAutocomplete.set(false)}
                style={AUTOCOMPLETE_STYLE}
              />
            ) : null}
            {showFileMention() ? (
              <FileMentionAutocomplete
                searchQuery={mentionQuery()}
                onFileSelect={handleFileSelect}
                onAgentSelect={handleAgentSelect}
                onClose={() => showFileMention.set(false)}
                style={AUTOCOMPLETE_STYLE}
              />
            ) : null}
            {showSnippetAutocomplete() ? (
              <SnippetAutocomplete
                searchQuery={snippetQuery()}
                onSnippetSelect={handleSnippetSelect}
                onClose={() => showSnippetAutocomplete.set(false)}
                style={AUTOCOMPLETE_STYLE}
              />
            ) : null}
          </View>
        </View>

        {current.sessionMode === "new" && execution.goalEnabled ? (
          <View testID={part("goal-budget")} class="flex-row flex-wrap items-center gap-x-8 gap-y-2">
            <CheckRow
              testID={part("goal-budget-toggle")}
              checked={execution.goalTokenBudget !== null}
              onChange={(hasBudget) => update((prev) => ({
                ...prev,
                execution: { ...prev.execution, goalTokenBudget: hasBudget ? 200_000 : null },
              }))}
              label={t("sessions.scheduledTasks.editor.goal.budgetLabel")}
              ariaLabel={t("sessions.scheduledTasks.editor.goal.budgetAria")}
            />
            {execution.goalTokenBudget !== null ? (
              <NumberInput
                testID={part("goal-budget-value")}
                value={execution.goalTokenBudget}
                onValueChange={(value: number) => {
                  if (Number.isFinite(value) && value > 0) {
                    update((prev) => ({ ...prev, execution: { ...prev.execution, goalTokenBudget: Math.floor(value) } }));
                  }
                }}
                min={1000}
                max={100000000}
                step={50000}
              />
            ) : null}
          </View>
        ) : null}
      </View>
    );
  };

  const footerRow = (): JSX.Element => {
    const current = draft();
    const { execution } = current;
    return (
      <View testID={part("footer")} class="flex-row items-center justify-between gap-3">
        <CheckRow
          testID={part("enabled")}
          checked={current.enabled}
          onChange={(enabled) => update((prev) => ({ ...prev, enabled }))}
          label={t("sessions.scheduledTasks.editor.enabled.label")}
          ariaLabel={t("sessions.scheduledTasks.editor.enabled.aria")}
        />
        <View class="flex-row items-center gap-2">
          {current.sessionMode === "new" ? (
            <View class="flex-row items-center gap-2">
              <View
                testID={part("auto-accept")}
                role="button"
                focusable
                class={EDITOR_TOGGLE_BUTTON_CLASS}
                onPress={() => update((prev) => ({
                  ...prev,
                  execution: { ...prev.execution, permissionAutoAccept: !prev.execution.permissionAutoAccept },
                }))}
                accessibilityState={{ pressed: execution.permissionAutoAccept }}
                accessibilityLabel={t("sessions.scheduledTasks.editor.permissionAutoAccept.aria")}
                tooltip={<TooltipContent side="top" sideOffset={6}><Text>{t("sessions.scheduledTasks.editor.permissionAutoAccept.label")}</Text></TooltipContent>}
              >
                {execution.permissionAutoAccept
                  ? <Icon name="shield-check" class="h-[18px] w-[18px] text-status-info" />
                  : <Icon name="shield-user" class="h-[18px] w-[18px]" />}
              </View>
              <View
                testID={part("goal")}
                role="button"
                focusable
                class={cx(EDITOR_TOGGLE_BUTTON_CLASS, execution.goalEnabled && "text-status-info")}
                onPress={() => update((prev) => ({
                  ...prev,
                  execution: { ...prev.execution, goalEnabled: !prev.execution.goalEnabled },
                }))}
                accessibilityState={{ pressed: execution.goalEnabled }}
                accessibilityLabel={t("sessions.scheduledTasks.editor.goal.aria")}
                tooltip={<TooltipContent side="top" sideOffset={6}><Text>{t("sessions.scheduledTasks.editor.goal.label")}</Text></TooltipContent>}
              >
                <Icon name={execution.goalEnabled ? "target-fill" : "target"} class="h-[18px] w-[18px]" />
              </View>
            </View>
          ) : null}
          <Button testID={part("cancel")} variant="ghost" size="sm" onPress={() => props.onOpenChange(false)} disabled={saving()}>
            <Text>{t("sessions.scheduledTasks.editor.actions.cancel")}</Text>
          </Button>
          <Button testID={part("save")} size="sm" onPress={() => void handleSubmit()} disabled={saving()}>
            <Text>{saving() ? t("sessions.scheduledTasks.editor.actions.saving") : t("sessions.scheduledTasks.editor.actions.save")}</Text>
          </Button>
        </View>
      </View>
    );
  };

  return () => {
    const title = props.task ? t("sessions.scheduledTasks.editor.title.edit") : t("sessions.scheduledTasks.editor.title.new");
    const description = t("sessions.scheduledTasks.editor.description");

    if (isMobile()) {
      return (
        <MobileOverlayPanel
          testID={props.testID}
          open={props.open}
          title={title}
          onClose={() => props.onOpenChange(false)}
          contentMaxHeight={640}
          renderHeader={(closeButton) => (
            <View class="flex-col gap-1 border-b border-edge-muted px-3 py-2">
              <View class="flex-row items-center justify-between gap-2">
                <Text role="header" class="text-[13.5px] leading-[20px] font-semibold text-foreground">{title}</Text>
                {closeButton}
              </View>
              <Text class={cx(MICRO, "text-muted-foreground")}>{description}</Text>
            </View>
          )}
          footer={footerRow()}
        >
          {formBody()}
        </MobileOverlayPanel>
      );
    }

    return (
      <Dialog open={props.open} onOpenChange={props.onOpenChange}>
        <DialogContent
          testID={props.testID}
          accessibilityDescription={description}
          class={`max-w-[720px] w-[90%] h-[680px] max-h-[${Math.round(windowSize().height * 0.85)}px] gap-0 p-0 overflow-hidden`}
        >
          <View class="shrink-0 px-4 pt-5 pb-3 sm:px-6">
            <View class="mx-auto w-full max-w-2xl">
              <DialogTitle testID={part("title")} class="items-start font-medium">{title}</DialogTitle>
              <DialogDescription testID={part("description")} class="mt-0.5 items-start">{description}</DialogDescription>
            </View>
          </View>
          <ScrollableOverlay outerClass="flex-1 min-h-0" useScrollShadow scrollShadowSize={64} hideTopScrollShadow>
            <View class="mx-auto w-full max-w-2xl px-4 pb-5 sm:px-6">{formBody()}</View>
          </ScrollableOverlay>
          <View class="shrink-0 px-4 py-3 sm:px-6">
            <View class="mx-auto w-full max-w-2xl">{footerRow()}</View>
          </View>
        </DialogContent>
      </Dialog>
    );
  };
}

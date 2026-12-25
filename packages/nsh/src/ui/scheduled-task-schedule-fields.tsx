import { computed, Text, View } from "nsh";

import type { ScheduledTaskDraft } from "@/components/session/scheduledTaskEditorDraft";

import { currentIntlLocale, t, translate } from "../lib/i18n";
import { DateTimeFormat } from "../lib/i18n/intl";
import { Button } from "./button";
import { calendarPreferences } from "./calendar-preferences";
import { Checkbox } from "./checkbox";
import { cx } from "./class-names";
import { DatePicker, TimePill } from "./date-time/date-time";
import { FOCUS_FILL } from "./focus";
import { Icon } from "./icon";
import { Input } from "./input/input";
import type { ScheduledTaskEditorDialogProps } from "./scheduled-task-editor-dialog";
import { FieldLabel } from "./scheduled-task-editor-fields";
import { NO_TARGETS, type ScheduleKind } from "./scheduled-task-editor-model";
import type { ScheduledTaskCronSource } from "./scheduled-task-editor-sources";
import type { TaskEditor } from "./scheduled-task-editor-state";
import { Select, type SelectOption } from "./select";

export const EDITOR_TOGGLE_BUTTON_CLASS = "h-6 w-6 items-center justify-center text-foreground shrink-0";
export const META = "text-[12.5px] leading-[18px]";
export const MICRO = "text-[12px] leading-[17px]";
export const FALLBACK_TIMEZONES = [
  "UTC",
  "Europe/Kyiv",
  "Europe/London",
  "Europe/Berlin",
  "America/New_York",
  "America/Los_Angeles",
  "Asia/Tokyo",
];
export function TimezoneSelect(props: { value: string; options: readonly string[]; onChange: (timezone: string) => void; testID?: string }) {
  const options = (): SelectOption[] => props.options.map((timezone) => ({ value: timezone, title: timezone }));
  return (
    <Select
      testID={props.testID}
      label={t("sessions.scheduledTasks.editor.timezone.label")}
      options={options()}
      value={props.value}
      onValueChange={props.onChange}
      triggerClass="w-fit max-w-full"
    />
  );
}

export function CronScheduleSection(props: {
  draft: ScheduledTaskDraft;
  update: (change: (prev: ScheduledTaskDraft) => ScheduledTaskDraft) => void;
  cron?: ScheduledTaskCronSource;
  timezones: readonly string[];
  testID?: string;
}) {
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  const setCron = (cronExpression: string) => props.update((prev) => ({ ...prev, schedule: { ...prev.schedule, cronExpression } }));
  const cronExpression = () => props.draft.schedule.cronExpression;
  const timezone = () => props.draft.schedule.timezone;
  const validation = computed(() => cronExpression().trim() && props.cron ? props.cron.isValid(cronExpression()) : null);
  const nextRuns = computed(() => {
    const format = new DateTimeFormat(currentIntlLocale(), { timeZone: timezone(), month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    return (validation()?.valid && props.cron ? props.cron.nextRuns(cronExpression(), timezone()) : []).map((date) => format.format(date)).join(", ");
  });
  return (
    <View class="flex-col gap-3">
      <View class="flex-col gap-1">
        <FieldLabel required>{t("sessions.scheduledTasks.editor.cronExpression.label")}</FieldLabel>
        <Input
          testID={part("cron")}
          value={cronExpression()}
          onChange={setCron}
          label={t("sessions.scheduledTasks.editor.cronExpression.label")}
          placeholder={t("sessions.scheduledTasks.editor.cronExpression.placeholder")}
          class="w-full max-w-xs"
          inputClass="font-mono"
        />
        <If when={validation()?.valid === false}>
          <Text testID={part("cron-invalid")} class={cx(MICRO, "text-destructive")}>{t("sessions.scheduledTasks.editor.validation.cronInvalid")}</Text>
        </If>
      </View>
      <If when={nextRuns() !== ""}>
        <View class="flex-col gap-1">
          <Text class={cx(META, "text-muted-foreground")}>{t("sessions.scheduledTasks.editor.cronExpression.nextRuns")}</Text>
          <Text class={cx(MICRO, "text-foreground")}>{nextRuns()}</Text>
        </View>
      </If>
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
          value={timezone()}
          options={props.timezones}
          onChange={(next) => props.update((prev) => ({ ...prev, schedule: { ...prev.schedule, timezone: next } }))}
        />
      </View>
    </View>
  );
}

export function createScheduleFields(editor: TaskEditor, props: ScheduledTaskEditorDialogProps) {
  const {
    timeFormat, weekStart, draft, live, projectId, variantOptions, part, update, timezones, setTimezone, toggleWeekday, updateTimeAt,
    removeTimeAt, addTime,
  } = editor;

  const timePill = (value: () => string, onChange: (next: string) => void, testID?: string) => (
    <TimePill
      testID={testID}
      value={value()}
      use24Hour={calendarPreferences(currentIntlLocale(), timeFormat(), weekStart()).use24Hour}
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

  const schedule = () => draft().schedule;
  const execution = () => draft().execution;
  const targets = () => live?.targets() ?? props.targetsOf?.(projectId()) ?? NO_TARGETS;
  const selectedVariant = () => execution().variant && variantOptions().includes(execution().variant) ? execution().variant : "__default";
  const weekdays = () => calendarPreferences(currentIntlLocale(), timeFormat(), weekStart()).weekdays;

  const onceFields = () => (
    <View class="flex-col gap-x-4 gap-y-3 sm:flex-row">
      <View class="flex-col gap-1 sm:flex-1">
        <FieldLabel>{t("sessions.scheduledTasks.editor.date.label")}</FieldLabel>
        <DatePicker
          testID={part("date")}
          value={schedule().onceDate}
          onChange={(onceDate: string) => update((prev) => ({ ...prev, schedule: { ...prev.schedule, onceDate } }))}
          placeholder={t("sessions.scheduledTasks.editor.date.placeholder")}
          disablePast
          timeFormat={timeFormat()}
          weekStart={weekStart()}
        />
      </View>
      <View class="min-w-0 flex-col gap-1 sm:flex-1">
        <FieldLabel>{t("sessions.scheduledTasks.editor.time.label")}</FieldLabel>
        {timePill(() => schedule().onceTime, (onceTime) => update((prev) => ({ ...prev, schedule: { ...prev.schedule, onceTime } })), part("once-time"))}
        <View class="mt-2 flex-col gap-1">
          <FieldLabel>{t("sessions.scheduledTasks.editor.timezone.label")}</FieldLabel>
          <TimezoneSelect testID={part("timezone")} value={schedule().timezone} options={timezones()} onChange={setTimezone} />
        </View>
      </View>
    </View>
  );

  const repeatingFields = () => (
    <View class="flex-col gap-x-4 gap-y-3 sm:flex-row sm:flex-wrap">
      <If when={schedule().kind === "weekly"}>
        <View testID={part("weekdays")} class="w-full flex-col gap-1">
          <FieldLabel>{t("sessions.scheduledTasks.editor.weekdays.label")}</FieldLabel>
          <View class="flex-row flex-wrap gap-x-3 gap-y-2">
            <Each of={weekdays()} key={(weekday) => weekday.value}>{(weekday) => {
              const checked = () => schedule().weekdays.includes(weekday().value);
              return (
                <View class={cx("group flex-row items-center gap-1.5 px-0.5 py-0.5", checked() ? "text-foreground" : "text-muted-foreground")}>
                  <Checkbox
                    testID={part(`weekday-${weekday().value}`)}
                    checked={checked()}
                    onChange={(next: boolean) => toggleWeekday(weekday().value, next)}
                    ariaLabel={weekday().label}
                  />
                  <Text role="button" class={cx(META, "group-hover:text-foreground", FOCUS_FILL)} onPress={() => toggleWeekday(weekday().value, !checked())}>{weekday().label}</Text>
                </View>
              );
            }}</Each>
          </View>
        </View>
      </If>
      <View class="flex-col gap-2 sm:flex-1">
        <FieldLabel>{t("sessions.scheduledTasks.editor.times.label")}</FieldLabel>
        <View class="flex-col gap-2">
          <Each of={schedule().times} key="index">{(time, index) => (
            <View class="flex-row items-center gap-2">
              <View class="shrink-0">{timePill(time, (next) => updateTimeAt(index(), next), part(`time-${index()}`))}</View>
              <If when={schedule().times.length > 1}>
                <Button
                  testID={part(`time-${index()}-remove`)}
                  size="icon"
                  variant="ghost"
                  onPress={() => removeTimeAt(index())}
                  accessibilityLabel={t("sessions.scheduledTasks.editor.times.removeAria")}
                >
                  <Icon name="close" class="h-4 w-4" />
                </Button>
              </If>
            </View>
          )}</Each>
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
        <TimezoneSelect testID={part("timezone")} value={schedule().timezone} options={timezones()} onChange={setTimezone} />
      </View>
    </View>
  );

  const cronFields = () => (
    <CronScheduleSection testID={props.testID} draft={draft()} update={update} cron={props.cron} timezones={timezones()} />
  );

  return { targets, scheduleKinds, scheduleKindLabel, schedule, isScheduleKind, repeatingFields, onceFields, cronFields, execution, selectedVariant };
}

export type ScheduleFields = ReturnType<typeof createScheduleFields>;

import { computed, signal, Text, View } from "nsh";
import { Slider as NativeSlider } from "nsh/base";

import { blockProps, DEFAULT_TIME, sliderStart } from "@/components/chat/uiBlocks/catalog";
import { useUIStore } from "@/stores/useUIStore";

import { currentIntlLocale, t } from "../lib/i18n";
import { select } from "../state/bind";
import { Choice } from "./choice-field";
import { calendarPreferences } from "./calendar-preferences";
import { cx } from "./class-names";
import { DatePicker, TimePill } from "./date-time/date-time";
import { Input as FieldInput } from "./input/input";
import { ShortTextarea } from "./note-field";
import { FormContext, TestIDContext } from "./ui-block-form";
import { formatWithUnit, parseProps } from "./ui-block-kit";
import type { NodeProps } from "./ui-block-kit";
import { META, MICRO } from "./ui-block-tones";

function FieldLabel(props: { label?: string }) {
  return <If when={Boolean(props.label)}><Text class={cx("font-medium text-foreground", META)}>{props.label}</Text></If>;
}

export function BlockChoice(props: NodeProps) {
  const form = FormContext();
  const testID = TestIDContext();
  return <Choice props={props.props} form={form()} testID={testID ? `${testID}-choice` : undefined} />;
}

export function Input(props: NodeProps) {
  const form = FormContext();
  const parsed = computed(() => parseProps(blockProps.Input, props.props));
  return () => {
    const value = parsed();
    if (!value) return null;
    const text = () => {
      const current = form().values[value.name];
      return Array.isArray(current) ? current.join(", ") : (current ?? "");
    };
    const change = (next: string) => form().setValue(value.name, next);
    const label = value.label || value.name;
    return (
      <View class="gap-1">
        <FieldLabel label={value.label} />
        {value.multiline ? (
          <ShortTextarea rows={2} value={text()} placeholder={value.placeholder} aria-label={label} disabled={form().disabled} onChange={(event) => change(event.target.value)} />
        ) : (
          <FieldInput value={text()} placeholder={value.placeholder} disabled={form().disabled} label={label} onChange={change} />
        )}
      </View>
    );
  };
}

export function DateInput(props: NodeProps) {
  const form = FormContext();
  const parsed = computed(() => parseProps(blockProps.DateInput, props.props));
  const pendingTime = signal(DEFAULT_TIME);
  const timeFormat = select(useUIStore, (state) => state.timeFormatPreference);
  const use24Hour = computed(() => calendarPreferences(currentIntlLocale(), timeFormat()).use24Hour);
  return () => {
    const value = parsed();
    if (!value) return null;
    const text = () => {
      const current = form().values[value.name];
      return Array.isArray(current) ? "" : (current ?? "");
    };
    const date = () => text().slice(0, 10);
    const time = () => text().slice(11, 16) || pendingTime();
    const set = (nextDate: string, nextTime: string) => {
      if (!form().disabled) form().setValue(value.name, value.time ? `${nextDate}T${nextTime}` : nextDate);
    };
    return (
      <View class="gap-1">
        <FieldLabel label={value.label} />
        <View class="min-w-0 flex-row flex-wrap items-center gap-2">
          <DatePicker
            value={date()}
            onChange={(nextDate) => set(nextDate, time())}
            placeholder={t("sessions.scheduledTasks.editor.date.placeholder")}
            ariaLabel={value.label || value.name}
            disabled={form().disabled}
          />
          {value.time ? (
            <TimePill
              value={time()}
              use24Hour={use24Hour()}
              hourAriaLabel={t("sessions.scheduledTasks.editor.time.hourAria")}
              minuteAriaLabel={t("sessions.scheduledTasks.editor.time.minuteAria")}
              periodAriaLabel={t("sessions.scheduledTasks.editor.time.periodAria")}
              amLabel={t("sessions.scheduledTasks.editor.time.period.am")}
              pmLabel={t("sessions.scheduledTasks.editor.time.period.pm")}
              onChange={(nextTime) => {
                pendingTime.set(nextTime);
                if (date()) set(date(), nextTime);
              }}
            />
          ) : null}
        </View>
      </View>
    );
  };
}

export function Slider(props: NodeProps) {
  const form = FormContext();
  const parsed = computed(() => parseProps(blockProps.Slider, props.props));
  return () => {
    const value = parsed();
    if (!value) return null;
    const position = () => {
      const stored = Number(form().values[value.name]);
      return Number.isFinite(stored) ? stored : sliderStart(value);
    };
    const step = value.step ?? 1;
    const last = Number((value.min + Math.floor((value.max - value.min) / step + 1e-9) * step).toPrecision(12));
    return (
      <View class="max-w-md gap-1.5">
        <View class={cx("flex-row items-baseline justify-between gap-3", META)}>
          <Text class="font-medium text-foreground">{value.label || value.name}</Text>
          <Text class="font-semibold tabular-nums text-foreground">{formatWithUnit(position(), value.unit)}</Text>
        </View>
        <View class={cx("h-1.5 w-full rounded-full bg-interactive-border", form().disabled && "opacity-50")}>
          <NativeSlider
            accessibilityLabel={value.label || value.name}
            min={value.min}
            max={last}
            step={step}
            value={position()}
            disabled={form().disabled}
            onChange={({ value: next }) => {
              if (Array.isArray(next) || form().disabled) return;
              const settled = Number(next.toPrecision(12));
              if (settled !== position()) form().setValue(value.name, String(settled));
            }}
            class="absolute inset-x-0 -top-[0.3125rem] h-4 px-2"
            trackClass="h-4 w-full justify-center"
            indicatorClass="h-1.5 bg-transparent"
            rangeClass="bg-transparent"
            thumbClass="size-4 rounded-full bg-primary-base"
          />
        </View>
        <View class={cx("flex-row justify-between tabular-nums text-muted-foreground", MICRO)}>
          <Text>{formatWithUnit(value.min, value.unit)}</Text>
          <Text>{formatWithUnit(value.max, value.unit)}</Text>
        </View>
      </View>
    );
  };
}

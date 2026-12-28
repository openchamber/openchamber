import { cleanup, computed, effect, keymap, signal, Text, View } from "nsh";
import type { InputRef } from "nsh";
import { Input, Popover, Select } from "nsh/base";

import { useUIStore } from "@/stores/useUIStore";

import { currentIntlLocale } from "../../lib/i18n";
import { select } from "../../state/bind";
import { Button } from "../button";
import { DialogCollisionBoundary } from "../dialog/collision-boundary";
import { DropdownTrigger } from "../dropdown-trigger/dropdown-trigger";
import { FLOATING_SHADOW } from "../elevation";
import { Edge } from "../edge";
import { FOCUS_FILL } from "../focus";
import { Icon } from "../icon";
import { FieldEdges } from "../input/input";
import { closeKeyboardFor, COLLISION_PADDING } from "../select";
import { calendarPreferences } from "../calendar-preferences";
import type { TimeFormatPreference, WeekStartPreference } from "../calendar-preferences";
import { keepLettersFromList } from "../typed-letters";

function parseISODateToLocal(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  if (Number.isNaN(date.getTime()) || date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null;
  }
  return date;
}

function formatLocalDateISO(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatDateLabel(isoDate: string, fallback: string, locale: string): string {
  const date = parseISODateToLocal(isoDate);
  if (!date) return fallback;
  return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", year: "numeric" }).format(date);
}

const shiftMonth = (date: Date, delta: number) => new Date(date.getFullYear(), date.getMonth() + delta, 1);
const startOfMonth = (date: Date) => new Date(date.getFullYear(), date.getMonth(), 1);
const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
const isSameCalendarDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

type CalendarCell = { date: Date; inCurrentMonth: boolean };

function calendarCells(monthDate: Date, weekStartsOn: number): CalendarCell[] {
  const year = monthDate.getFullYear();
  const month = monthDate.getMonth();
  const leadDays = (new Date(year, month, 1).getDay() - weekStartsOn + 7) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const daysInPrevMonth = new Date(year, month, 0).getDate();
  const cells: CalendarCell[] = [];
  for (let index = 0; index < 42; index += 1) {
    const dayOffset = index - leadDays + 1;
    if (dayOffset <= 0) {
      cells.push({ date: new Date(year, month - 1, daysInPrevMonth + dayOffset), inCurrentMonth: false });
    } else if (dayOffset > daysInMonth) {
      cells.push({ date: new Date(year, month + 1, dayOffset - daysInMonth), inCurrentMonth: false });
    } else {
      cells.push({ date: new Date(year, month, dayOffset), inCurrentMonth: true });
    }
  }
  return cells;
}

type Meridiem = "AM" | "PM";
type TimeParts = { hour24: string; hour12: string; minute: string; meridiem: Meridiem };

function parse24hTime(value: string): TimeParts {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!match) return { hour24: "00", hour12: "12", minute: "00", meridiem: "AM" };
  const hour24 = Number(match[1]);
  const rawHour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return {
    hour24: String(hour24).padStart(2, "0"),
    hour12: String(rawHour12).padStart(2, "0"),
    minute: match[2],
    meridiem: hour24 >= 12 ? "PM" : "AM",
  };
}

function to24hTime(hour12: string, minute: string, meridiem: Meridiem): string {
  const hourRaw = Number(hour12);
  const minuteRaw = Number(minute);
  const hour = Number.isFinite(hourRaw) ? Math.min(12, Math.max(1, hourRaw)) : 12;
  const minuteNumber = Number.isFinite(minuteRaw) ? Math.min(59, Math.max(0, minuteRaw)) : 0;
  const hour24 = (hour % 12) + (meridiem === "PM" ? 12 : 0);
  return `${String(hour24).padStart(2, "0")}:${String(minuteNumber).padStart(2, "0")}`;
}

function to24hFrom24Hour(hour24: string, minute: string): string {
  const hourRaw = Number(hour24);
  const minuteRaw = Number(minute);
  const hour = Number.isFinite(hourRaw) ? Math.min(23, Math.max(0, hourRaw)) : 0;
  const minuteNumber = Number.isFinite(minuteRaw) ? Math.min(59, Math.max(0, minuteRaw)) : 0;
  return `${String(hour).padStart(2, "0")}:${String(minuteNumber).padStart(2, "0")}`;
}

function validNumber(value: string, config: { max: number; min?: number; loop?: boolean }): string {
  const { max, min = 0, loop = false } = config;
  let numeric = Number.parseInt(value, 10);
  if (!Number.isFinite(numeric)) return "00";
  if (loop) {
    if (numeric > max) numeric = min;
    if (numeric < min) numeric = max;
  } else {
    numeric = Math.min(max, Math.max(min, numeric));
  }
  return String(numeric).padStart(2, "0");
}

const valid12Hour = (value: string) => (/^(0[1-9]|1[0-2])$/.test(value) ? value : validNumber(value, { min: 1, max: 12 }));
const validMinute = (value: string) => (/^[0-5][0-9]$/.test(value) ? value : validNumber(value, { max: 59 }));
const valid24Hour = (value: string) => validNumber(value, { min: 0, max: 23 });
const arrowHour12 = (value: string, step: number) =>
  validNumber(String(Number.parseInt(value, 10) + step), { min: 1, max: 12, loop: true });
const arrowHour24 = (value: string, step: number) =>
  validNumber(String(Number.parseInt(value, 10) + step), { min: 0, max: 23, loop: true });
const arrowMinute = (value: string, step: number) =>
  validNumber(String(Number.parseInt(value, 10) + step), { min: 0, max: 59, loop: true });

export type TimePillProps = {
  value: string;
  onChange: (next: string) => void;
  use24Hour: boolean;
  hourAriaLabel: string;
  minuteAriaLabel: string;
  periodAriaLabel: string;
  amLabel: string;
  pmLabel: string;
  testID?: string;
};

const TIME_FIELD =
  "h-6 w-7 shrink-0 rounded-[4px] bg-transparent text-center font-mono text-[14px] tabular-nums text-foreground focus:bg-interactive-hover";

export function TimePill(props: TimePillProps) {
  const dialog = DialogCollisionBoundary();
  const parts = computed(() => parse24hTime(props.value));
  const hourDraft = signal<string | null>(null);
  const minuteDraft = signal<string | null>(null);
  let hourInput: InputRef | undefined;
  let minuteInput: InputRef | undefined;
  let minuteCaret = 0;

  const emitHour = (digits: string) =>
    props.onChange(
      props.use24Hour
        ? to24hFrom24Hour(valid24Hour(digits), parts().minute)
        : to24hTime(valid12Hour(digits), parts().minute, parts().meridiem),
    );
  const emitMinute = (digits: string) =>
    props.onChange(
      props.use24Hour
        ? to24hFrom24Hour(parts().hour24, validMinute(digits))
        : to24hTime(parts().hour12, validMinute(digits), parts().meridiem),
    );

  const changeHour = (raw: string) => {
    const digits = raw.replace(/\D/g, "").slice(0, 2);
    hourDraft.set(digits);
    if (digits.length === 2) {
      emitHour(digits);
      hourDraft.set(null);
      minuteInput?.focus();
    }
  };
  const commitHour = () => {
    const digits = hourDraft();
    if (digits === null) return;
    hourDraft.set(null);
    if (digits.length === 0) return;
    emitHour(digits.padStart(2, "0"));
  };
  const changeMinute = (raw: string) => {
    const digits = raw.replace(/\D/g, "").slice(0, 2);
    minuteDraft.set(digits);
    minuteCaret = digits.length;
    bindMinuteLeft();
    if (digits.length === 2) {
      emitMinute(digits);
      minuteDraft.set(null);
    }
  };
  const commitMinute = () => {
    const digits = minuteDraft();
    if (digits === null) return;
    minuteDraft.set(null);
    if (digits.length === 0) return;
    emitMinute(digits.padStart(2, "0"));
  };
  const stepHour = (step: number) =>
    props.onChange(
      props.use24Hour
        ? to24hFrom24Hour(arrowHour24(parts().hour24, step), parts().minute)
        : to24hTime(arrowHour12(parts().hour12, step), parts().minute, parts().meridiem),
    );
  const stepMinute = (step: number) =>
    props.onChange(
      props.use24Hour
        ? to24hFrom24Hour(parts().hour24, arrowMinute(parts().minute, step))
        : to24hTime(parts().hour12, arrowMinute(parts().minute, step), parts().meridiem),
    );
  const setPeriod = (next: Meridiem) => {
    if (next !== parts().meridiem) props.onChange(to24hTime(parts().hour12, parts().minute, next));
  };

  let unbindHour: (() => void) | undefined;
  let unbindMinute: (() => void) | undefined;
  const keyOptions = { when: "always", forFocus: true, overFocused: true, repeat: true } as const;
  let minuteFocused = false;
  let unbindMinuteLeft: (() => void) | undefined;
  const bindMinuteLeft = () => {
    const wanted = minuteFocused && minuteCaret === 0;
    if (wanted && !unbindMinuteLeft) {
      unbindMinuteLeft = keymap.bind(
        "left",
        () => {
          commitMinute();
          hourInput?.focus();
        },
        keyOptions,
      );
    } else if (!wanted && unbindMinuteLeft) {
      unbindMinuteLeft();
      unbindMinuteLeft = undefined;
    }
  };

  cleanup(() => {
    unbindHour?.();
    unbindMinute?.();
    unbindMinuteLeft?.();
  });

  const partID = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);

  return (
    <View
      testID={props.testID}
      class={`group relative h-7 shrink-0 flex-row items-center gap-1 self-start rounded-[7px] bg-field-bg text-surface-elevated-foreground antialiased shadow-[inset_0_1px_2px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_2px_rgba(0,0,0,0.4)] ${props.use24Hour ? "px-2" : "ps-2 pe-1"}`}
    >
      <FieldEdges radius={7} />
      <Input
        testID={partID("hour")}
        ref={(ref) => {
          hourInput = ref;
        }}
        value={hourDraft() ?? (props.use24Hour ? parts().hour24 : parts().hour12)}
        keyboardType="number-pad"
        maxLength={2}
        caret={false}
        submitBehavior="submit"
        autoCorrect={false}
        autoComplete="off"
        accessibilityLabel={props.hourAriaLabel}
        onChange={({ value }) => changeHour(value)}
        onFocus={() => {
          hourDraft.set("");
          unbindHour?.();
          unbindHour = keymap.bind(
            {
              right: () => {
                commitHour();
                minuteInput?.focus();
              },
              up: () => {
                hourDraft.set(null);
                stepHour(1);
              },
              down: () => {
                hourDraft.set(null);
                stepHour(-1);
              },
            },
            keyOptions,
          );
        }}
        onBlur={() => {
          unbindHour?.();
          unbindHour = undefined;
          commitHour();
        }}
        class={TIME_FIELD}
      />
      <Text testID={partID("colon")} class="font-mono text-[14px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
        :
      </Text>
      <Input
        testID={partID("minute")}
        ref={(ref) => {
          minuteInput = ref;
        }}
        value={minuteDraft() ?? parts().minute}
        keyboardType="number-pad"
        maxLength={2}
        caret={false}
        submitBehavior="submit"
        autoCorrect={false}
        autoComplete="off"
        accessibilityLabel={props.minuteAriaLabel}
        onChange={({ value }) => changeMinute(value)}
        onSelectionChange={({ start }) => {
          minuteCaret = start;
          bindMinuteLeft();
        }}
        onFocus={() => {
          minuteDraft.set("");
          minuteFocused = true;
          minuteCaret = 0;
          bindMinuteLeft();
          unbindMinute?.();
          unbindMinute = keymap.bind(
            {
              up: () => {
                minuteDraft.set(null);
                stepMinute(1);
              },
              down: () => {
                minuteDraft.set(null);
                stepMinute(-1);
              },
            },
            keyOptions,
          );
        }}
        onBlur={() => {
          minuteFocused = false;
          bindMinuteLeft();
          unbindMinute?.();
          unbindMinute = undefined;
          commitMinute();
        }}
        class={TIME_FIELD}
      />
      {props.use24Hour ? null : (
        <Select
          accessibilityLabel={props.periodAriaLabel}
          items={[
            { value: "AM", title: props.amLabel },
            { value: "PM", title: props.pmLabel },
          ]}
          value={parts().meridiem}
          onChange={({ value }) => {
            if (value === "AM" || value === "PM") setPeriod(value);
          }}
          presentation="popover"
          onOpenChange={({ open }) => closeKeyboardFor(open)}
          align="center"
          offset={4}
          collisionPadding={COLLISION_PADDING}
          collisionBoundary={dialog?.() ?? undefined}
          trigger={
            <View testID={partID("period")} onFocusIn={keepLettersFromList} class={`ms-1 h-6 min-h-6 flex-row items-center gap-1.5 rounded-[7px] ps-2 pe-1 text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] whitespace-nowrap hover:bg-time-period-bg-hover ${FOCUS_FILL}`}>
              <Text testID={partID("period-value")} class="text-foreground">{parts().meridiem === "PM" ? props.pmLabel : props.amLabel}</Text>
              <Icon name="arrow-down-s" class="text-muted-foreground opacity-50" />
            </View>
          }
          popupClass={`${POPUP} pr-1.5`}
          listClass="p-1"
          itemClass="group relative w-full flex-row items-center gap-2 rounded-[9px] py-1.5 pe-8 ps-2 text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-surface-elevated-foreground focus:bg-interactive-hover hover:bg-interactive-hover"
          renderItem={(item) => (
            <>
              <Text>{item.title}</Text>
              <View class="absolute end-2 size-3.5 items-center justify-center opacity-0 group-selected:opacity-100">
                <Icon name="check" class="text-foreground" />
              </View>
            </>
          )}
        />
      )}
    </View>
  );
}

const POPUP =
  `relative min-w-[128px] overflow-hidden rounded-[12px] bg-dropdown-popup-bg backdrop-blur-[22px] dark:backdrop-blur-[26px] text-surface-elevated-foreground antialiased ${FLOATING_SHADOW}`;

export type DatePickerProps = {
  value: string;
  onChange: (isoDate: string) => void;
  placeholder: string;
  disablePast?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  locale?: string;
  weekStart?: WeekStartPreference;
  timeFormat?: TimeFormatPreference;
  today?: string;
  defaultOpen?: boolean;
  labels?: Partial<DatePickerLabels>;
  testID?: string;
  triggerClass?: string;
};

export type DatePickerLabels = {
  previousMonth: string;
  nextMonth: string;
  jumpToToday: string;
  today: string;
};

const DEFAULT_LABELS: DatePickerLabels = {
  previousMonth: "Previous month",
  nextMonth: "Next month",
  jumpToToday: "Jump to today",
  today: "Today",
};

const NAV_BUTTON = "h-8 w-8 items-center justify-center rounded-[7px] hover:bg-interactive-hover disabled:opacity-40";

export function DatePicker(props: DatePickerProps) {
  const storedWeekStart = select(useUIStore, (state) => state.weekStartPreference);
  const preferences = computed(() =>
    calendarPreferences(props.locale ?? currentIntlLocale(), props.timeFormat, props.weekStart ?? storedWeekStart()),
  );
  const label = (key: keyof DatePickerLabels) => props.labels?.[key] ?? DEFAULT_LABELS[key];
  const todayDate = (props.today ? parseISODateToLocal(props.today) : null) ?? startOfDay(new Date());
  const openState = signal(props.defaultOpen === true);
  const open = () => openState() && props.disabled !== true;
  effect(() => {
    if (props.disabled) openState.set(false);
  });
  const selected = () => parseISODateToLocal(props.value);
  const month = signal(startOfMonth(selected() ?? todayDate));
  const atFirstMonth = () => props.disablePast === true && month().getTime() <= startOfMonth(todayDate).getTime();
  const selectedLabel = () => {
    const date = selected();
    if (!date) return "";
    if (isSameCalendarDay(date, todayDate)) return label("today");
    return new Intl.DateTimeFormat(preferences().locale, { weekday: "short" }).format(date);
  };
  const pick = (isoDate: string) => {
    if (!props.disabled) props.onChange(isoDate);
  };
  const partID = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);

  const dayClass = (cell: CalendarCell) => {
    const iso = formatLocalDateISO(cell.date);
    const isSelected = iso === props.value;
    const isToday = isSameCalendarDay(cell.date, todayDate);
    const isPast = props.disablePast === true && cell.date.getTime() < todayDate.getTime();
    const base = isSelected
      ? "bg-interactive-selection text-interactive-selection-foreground"
      : isPast
        ? "text-muted-foreground-40"
        : cell.inCurrentMonth
          ? "text-foreground hover:bg-interactive-hover"
          : "text-muted-foreground-60 hover:bg-interactive-hover";
    return [
      "relative h-8 items-center justify-center rounded-[7px] text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]",
      base,
      isToday && !isSelected ? "bg-interactive-selection text-interactive-selection-foreground" : "",
      isPast ? "opacity-45" : "",
    ]
      .filter(Boolean)
      .join(" ");
  };

  return (
    <Popover
      open={open()}
      onOpenChange={({ open: next }) => {
        if (next) month.set(startOfMonth(parseISODateToLocal(props.value) ?? todayDate));
        openState.set(next);
      }}
      placement="bottom"
      align="start"
      offset={6}
      margin={8}
      trigger={
        <DropdownTrigger
          testID={props.testID}
          expanded={open()}
          disabled={props.disabled}
          accessibilityLabel={props.ariaLabel}
          class={`shrink-0 self-start antialiased${props.triggerClass ? ` ${props.triggerClass}` : ""}`}
        >
          <View class="flex-row items-center gap-2">
            <Icon name="calendar" class="text-muted-foreground" />
            <Text testID={partID("label")} class="text-foreground">{formatDateLabel(props.value, props.placeholder, preferences().locale)}</Text>
          </View>
        </DropdownTrigger>
      }
    >
      <View testID={partID("popup")} role="dialog" class={`${POPUP} w-[288px] p-3`}>
        <View class="mb-2 flex-row items-center justify-between">
          <View
            testID={partID("previous")}
            role="button"
            accessibilityLabel={label("previousMonth")}
            accessibilityState={{ disabled: atFirstMonth() }}
            disabled={atFirstMonth()}
            onPress={() => month.set(shiftMonth(month(), -1))}
            class={NAV_BUTTON}
          >
            <Icon name="arrow-left-s" />
          </View>
          <Text testID={partID("month")} class="text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground">
            {new Intl.DateTimeFormat(preferences().locale, { month: "long", year: "numeric" }).format(month())}
          </Text>
          <View
            testID={partID("next")}
            role="button"
            accessibilityLabel={label("nextMonth")}
            onPress={() => month.set(shiftMonth(month(), 1))}
            class={NAV_BUTTON}
          >
            <Icon name="arrow-right-s" />
          </View>
        </View>
        <View class="mb-1 grid grid-cols-7 gap-1 px-1">
          {preferences().weekdays.map((weekday) => (
            <View testID={partID(`weekday-${weekday.value}`)} class="items-center py-1">
              <Text class="whitespace-nowrap text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{weekday.label}</Text>
            </View>
          ))}
        </View>
        <View class="grid grid-cols-7 gap-1">
          {calendarCells(month(), preferences().weekStartsOn).map((cell) => {
            const iso = formatLocalDateISO(cell.date);
            const isPast = () => props.disablePast === true && cell.date.getTime() < todayDate.getTime();
            const isToday = isSameCalendarDay(cell.date, todayDate);
            return (
              <View
                testID={partID(`day-${iso}`)}
                role="button"
                accessibilityState={{ disabled: isPast(), selected: iso === props.value }}
                disabled={isPast()}
                onPress={() => {
                  if (isPast()) return;
                  pick(iso);
                  openState.set(false);
                }}
                class={dayClass(cell)}
              >
                {isToday && iso !== props.value ? <Edge radius={7} class="border border-ring" /> : null}
                <Text>{String(cell.date.getDate())}</Text>
              </View>
            );
          })}
        </View>
        <View class="mt-2 flex-row items-center justify-between border-t border-border pt-2">
          <Text testID={partID("weekday")} class="text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
            {selectedLabel()}
          </Text>
          <Button
            testID={partID("today")}
            variant="ghost"
            size="xs"
            label={label("jumpToToday")}
            onPress={() => {
              pick(formatLocalDateISO(todayDate));
              month.set(startOfMonth(todayDate));
            }}
          />
        </View>
      </View>
    </Popover>
  );
}

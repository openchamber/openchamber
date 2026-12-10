import { locale as systemLocale, localeSettings } from "nsh";

export type TimeFormatPreference = "auto" | "12h" | "24h";
export type WeekStartPreference = "auto" | "sunday" | "monday";

export type CalendarPreferenceOptions = {
  locale?: string;
  timeFormat?: TimeFormatPreference;
  weekStart?: WeekStartPreference;
};

export type CalendarPreferences = {
  locale: string;
  use24Hour: boolean;
  weekStartsOn: number;
  weekdays: { value: number; label: string }[];
};

const WEEKDAY_INDEXES = [0, 1, 2, 3, 4, 5, 6];

function localeWeekStart(): number {
  const firstDay = localeSettings().firstDayOfWeek;
  return typeof firstDay === "number" ? firstDay % 7 : 1;
}

function localeUses24Hour(locale: string): boolean {
  try {
    const options = new Intl.DateTimeFormat(locale, { hour: "numeric" }).resolvedOptions();
    if (typeof options.hour12 === "boolean") return !options.hour12;
    return options.hourCycle === "h23" || options.hourCycle === "h24";
  } catch {
    return true;
  }
}

function weekdayLabels(locale: string): string[] {
  const formatter = new Intl.DateTimeFormat(locale, { weekday: "short" });
  return WEEKDAY_INDEXES.map((offset) => formatter.format(new Date(2023, 0, 1 + offset)));
}

function rotate<T>(items: T[], start: number): T[] {
  return [...items.slice(start), ...items.slice(0, start)];
}

export function calendarPreferences(options: CalendarPreferenceOptions = {}): CalendarPreferences {
  const locale = options.locale ?? systemLocale();
  const use24Hour = options.timeFormat === "24h" ? true : options.timeFormat === "12h" ? false : localeUses24Hour(locale);
  const weekStartsOn = options.weekStart === "sunday" ? 0 : options.weekStart === "monday" ? 1 : localeWeekStart();
  const labels = weekdayLabels(locale);
  const weekdays = rotate(
    WEEKDAY_INDEXES.map((value) => ({ value, label: labels[value] ?? "" })),
    weekStartsOn,
  );
  return { locale, use24Hour, weekStartsOn, weekdays };
}

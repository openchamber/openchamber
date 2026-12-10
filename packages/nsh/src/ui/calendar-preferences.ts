const WEEKDAY_INDEXES = [0, 1, 2, 3, 4, 5, 6] as const;

export type TimeFormatPreference = "auto" | "12h" | "24h";
export type WeekStartPreference = "auto" | "sunday" | "monday";

function weekStartsOnFor(locale: string): number {
  try {
    const localeApi = (Intl as unknown as { Locale?: new (tag: string) => { weekInfo?: { firstDay?: number } } }).Locale;
    if (typeof localeApi !== "function") return 1;
    const firstDay = new localeApi(locale).weekInfo?.firstDay;
    return typeof firstDay === "number" ? firstDay % 7 : 1;
  } catch {
    return 1;
  }
}

function uses24HourFor(locale: string): boolean {
  try {
    const options = new Intl.DateTimeFormat(locale, { hour: "numeric" }).resolvedOptions();
    if (typeof options.hour12 === "boolean") return !options.hour12;
    return options.hourCycle === "h23" || options.hourCycle === "h24";
  } catch {
    return true;
  }
}

export function calendarPreferences(locale: string, timeFormat: TimeFormatPreference = "auto", weekStart: WeekStartPreference = "auto") {
  const use24Hour = timeFormat === "24h" ? true : timeFormat === "12h" ? false : uses24HourFor(locale);
  const weekStartsOn = weekStart === "sunday" ? 0 : weekStart === "monday" ? 1 : weekStartsOnFor(locale);
  const formatter = new Intl.DateTimeFormat(locale, { weekday: "short" });
  const labels = WEEKDAY_INDEXES.map((offset) => formatter.format(new Date(2023, 0, 1 + offset)));
  const all = WEEKDAY_INDEXES.map((value) => ({ value, label: labels[value] || "" }));
  const weekdays = [...all.slice(weekStartsOn), ...all.slice(0, weekStartsOn)];
  return { locale, use24Hour, weekStartsOn, weekdays };
}

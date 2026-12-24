import { localeSettings } from "nsh";

import { localizeDigits, namesAt, rangeSkeletonIndex, resolveLocale, skeletonIndex, type ResolvedLocale } from "./locale-data";

const HostDateTimeFormat = globalThis.Intl.DateTimeFormat;

export type DateTimeFormatOptions = {
  weekday?: "short";
  year?: "numeric";
  month?: "numeric" | "2-digit" | "short" | "long";
  day?: "numeric" | "2-digit";
  hour?: "numeric" | "2-digit";
  minute?: "numeric" | "2-digit";
  second?: "numeric" | "2-digit";
  dateStyle?: "medium";
  timeStyle?: "short";
  hour12?: boolean;
  hourCycle?: "h11" | "h12" | "h23" | "h24";
  timeZone?: string;
};

export type DateTimeFormatPart = { type: string; value: string };

export type ResolvedDateTimeFormatOptions = {
  locale: string;
  calendar: "gregory";
  numberingSystem: string;
  timeZone: string;
  hourCycle?: string;
  hour12?: boolean;
} & Omit<DateTimeFormatOptions, "timeZone" | "hour12" | "hourCycle">;

type Defaults = "date" | "time" | "all";

type Fields = { year: number; month: number; day: number; weekday: number; hour: number; minute: number; second: number };

const SKELETON_FIELDS = ["weekday", "year", "month", "day", "hour", "minute", "second", "dateStyle", "timeStyle", "hour12"] as const;
const DATE_FIELDS = ["weekday", "year", "month", "day"] as const;
const TIME_FIELDS = ["hour", "minute", "second"] as const;

const OFFSET = /^([+-])(\d{2}):?(\d{2})$/;

function zoneOffsetMinutes(timeZone: string): number | null {
  if (timeZone.toUpperCase() === "UTC" || timeZone === "Etc/UTC" || timeZone === "Etc/GMT" || timeZone === "GMT") return 0;
  const match = OFFSET.exec(timeZone);
  if (!match) return null;
  const minutes = Number(match[2]) * 60 + Number(match[3]);
  return match[1] === "-" ? -minutes : minutes;
}

function fieldsOf(time: number, timeZone: string | undefined): Fields {
  const offset = timeZone === undefined ? null : zoneOffsetMinutes(timeZone);
  if (timeZone === undefined || (offset === null && timeZone === localeSettings().timeZone)) {
    const date = new Date(time);
    return {
      year: date.getFullYear(),
      month: date.getMonth(),
      day: date.getDate(),
      weekday: date.getDay(),
      hour: date.getHours(),
      minute: date.getMinutes(),
      second: date.getSeconds(),
    };
  }
  if (offset !== null) {
    const date = new Date(time + offset * 60_000);
    return {
      year: date.getUTCFullYear(),
      month: date.getUTCMonth(),
      day: date.getUTCDate(),
      weekday: date.getUTCDay(),
      hour: date.getUTCHours(),
      minute: date.getUTCMinutes(),
      second: date.getUTCSeconds(),
    };
  }
  const parts = new HostDateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
    weekday: "short",
  }).formatToParts(time);
  const read = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return {
    year: Number(read("year")),
    month: Number(read("month")) - 1,
    day: Number(read("day")),
    weekday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(read("weekday")),
    hour: Number(read("hour")) % 24,
    minute: Number(read("minute")),
    second: Number(read("second")),
  };
}

const pad = (value: number, width: number) => String(value).padStart(width, "0");

function render(token: string, fields: Fields, digits: string | null): DateTimeFormatPart {
  if (token.startsWith("'")) return { type: "literal", value: token.slice(1) };
  const named = token.indexOf("#");
  if (named > 0) {
    const names = namesAt(Number(token.slice(named + 1)));
    const kind = token.slice(0, named);
    if (kind === "M") return { type: "month", value: names[fields.month] };
    if (kind === "E") return { type: "weekday", value: names[fields.weekday] };
    return { type: "dayPeriod", value: names[fields.hour] };
  }
  const width = token.length;
  const number = (type: string, value: number) => ({ type, value: localizeDigits(pad(value, width), digits) });
  switch (token[0]) {
    case "y":
      return number("year", width === 2 ? fields.year % 100 : fields.year);
    case "M":
      return number("month", fields.month + 1);
    case "d":
      return number("day", fields.day);
    case "h":
      return number("hour", fields.hour % 12 || 12);
    case "K":
      return number("hour", fields.hour % 12);
    case "H":
      return number("hour", fields.hour);
    case "k":
      return number("hour", fields.hour || 24);
    case "m":
      return number("minute", fields.minute);
    case "s":
      return number("second", fields.second);
    default:
      throw new RangeError(`unknown date token ${token}`);
  }
}

export class DateTimeFormat {
  readonly #locale: ResolvedLocale;
  readonly #options: DateTimeFormatOptions;
  readonly #key: string;
  readonly #pattern: string[];
  readonly #timeZone: string | undefined;

  constructor(locales?: string | readonly string[], options: DateTimeFormatOptions = {}, defaults: Defaults = "date", required: Defaults = "all") {
    this.#locale = resolveLocale(locales);
    const skeleton: DateTimeFormatOptions = { ...options };
    if (skeleton.hour12 === undefined && skeleton.hourCycle !== undefined) skeleton.hour12 = skeleton.hourCycle === "h11" || skeleton.hourCycle === "h12";
    const hasStyle = skeleton.dateStyle !== undefined || skeleton.timeStyle !== undefined;
    const hasDate = DATE_FIELDS.some((field) => skeleton[field] !== undefined);
    const hasTime = TIME_FIELDS.some((field) => skeleton[field] !== undefined);
    if (!hasStyle) {
      const needDefaults = required === "date" ? !hasDate : required === "time" ? !hasTime : !hasDate && !hasTime;
      if (needDefaults && (defaults === "date" || defaults === "all")) Object.assign(skeleton, { year: "numeric", month: "numeric", day: "numeric" });
      if (needDefaults && (defaults === "time" || defaults === "all")) Object.assign(skeleton, { hour: "numeric", minute: "numeric", second: "numeric" });
    }
    if (skeleton.hour === undefined && skeleton.timeStyle === undefined) delete skeleton.hour12;
    const key = SKELETON_FIELDS.filter((field) => skeleton[field] !== undefined).map((field) => `${field}=${String(skeleton[field])}`).join(",");
    const index = skeletonIndex(key);
    if (index < 0) throw new RangeError(`no date pattern for {${key}} in the NSH app: add the skeleton to DATE_SKELETONS in tools/i18n/intl.mjs`);
    this.#key = key;
    this.#pattern = this.#locale.table.dates[index];
    this.#options = skeleton;
    if (options.timeZone !== undefined && zoneOffsetMinutes(options.timeZone) === null && options.timeZone !== localeSettings().timeZone) {
      new HostDateTimeFormat("en-US", { timeZone: options.timeZone });
    }
    this.#timeZone = options.timeZone;
  }

  formatToParts(date: Date | number = Date.now()): DateTimeFormatPart[] {
    const time = date instanceof Date ? date.getTime() : date;
    if (!Number.isFinite(time)) throw new RangeError("Invalid time value");
    const fields = fieldsOf(time, this.#timeZone);
    return this.#pattern.slice(1).map((token) => render(token, fields, this.#locale.table.digits));
  }

  format(date: Date | number = Date.now()): string {
    return this.formatToParts(date).map((part) => part.value).join("");
  }

  formatRange(start: Date | number, end: Date | number): string {
    const [from, to] = [start, end].map((date) => {
      const time = date instanceof Date ? date.getTime() : date;
      if (!Number.isFinite(time)) throw new RangeError("Invalid time value");
      return fieldsOf(time, this.#timeZone);
    });
    const index = rangeSkeletonIndex(this.#key);
    if (index < 0) throw new RangeError(`no range pattern for {${this.#key}} in the NSH app: add the skeleton to RANGE_SKELETONS in tools/i18n/intl.mjs`);
    const difference = (["year", "month", "day"] as const).find((field) => from[field] !== to[field]);
    if (!difference) return this.format(start);
    return this.#locale.table.ranges[index][difference]
      .map((token) => (token.startsWith(">") ? render(token.slice(1), to, this.#locale.table.digits) : render(token, from, this.#locale.table.digits)).value)
      .join("");
  }

  resolvedOptions(): ResolvedDateTimeFormatOptions {
    const { timeZone: _zone, hour12: _hour12, hourCycle: _cycle, ...fields } = this.#options;
    const cycle = this.#pattern[0];
    const resolved: ResolvedDateTimeFormatOptions = {
      locale: this.#locale.entry.resolved,
      calendar: "gregory",
      numberingSystem: this.#locale.table.digits ? "arab" : "latn",
      timeZone: this.#timeZone ?? localeSettings().timeZone,
      ...fields,
    };
    if (cycle) {
      resolved.hourCycle = cycle;
      resolved.hour12 = cycle === "h11" || cycle === "h12";
    }
    return resolved;
  }
}

function toLocale(date: Date | number, kind: Defaults, locales?: string | readonly string[], options?: DateTimeFormatOptions): string {
  const time = date instanceof Date ? date.getTime() : date;
  if (!Number.isFinite(time)) return "Invalid Date";
  return new DateTimeFormat(locales, options, kind, kind).format(time);
}

export function dateToLocaleString(date: Date | number, locales?: string | readonly string[], options?: DateTimeFormatOptions): string {
  return toLocale(date, "all", locales, options);
}

export function dateToLocaleDateString(date: Date | number, locales?: string | readonly string[], options?: DateTimeFormatOptions): string {
  return toLocale(date, "date", locales, options);
}

export function dateToLocaleTimeString(date: Date | number, locales?: string | readonly string[], options?: DateTimeFormatOptions): string {
  return toLocale(date, "time", locales, options);
}

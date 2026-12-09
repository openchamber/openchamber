import { currentIntlLocale } from "./i18n";
import { dateToLocaleString, dateToLocaleTimeString, type DateTimeFormatOptions } from "./i18n/intl";

export type TimeFormatPreference = "auto" | "12h" | "24h";

type TimePrecision = "minute" | "second";

const getHour12Option = (preference: TimeFormatPreference): boolean | undefined => {
  if (preference === "12h") return true;
  if (preference === "24h") return false;
  return undefined;
};

export const formatTimeForPreference = (
  timestamp: number | Date,
  preference: TimeFormatPreference,
  options: { precision?: TimePrecision; hour?: "numeric" | "2-digit"; fallback?: string } = {},
): string => {
  const date = timestamp instanceof Date ? timestamp : new Date(timestamp);
  if (!Number.isFinite(date.getTime())) {
    return options.fallback ?? "";
  }

  return dateToLocaleTimeString(date, currentIntlLocale(), {
    hour: options.hour ?? "numeric",
    minute: "2-digit",
    second: options.precision === "second" ? "2-digit" : undefined,
    hour12: getHour12Option(preference),
  });
};

export const formatMinutesOrHours = (totalSeconds: number): string => {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  if (hours > 0) return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  return `${minutes}m ${totalSeconds % 60}s`;
};

export const formatDateTimeForPreference = (
  timestamp: number | Date,
  preference: TimeFormatPreference,
  options: DateTimeFormatOptions,
): string => {
  const date = timestamp instanceof Date ? timestamp : new Date(timestamp);
  if (!Number.isFinite(date.getTime())) {
    return "";
  }

  return dateToLocaleString(date, currentIntlLocale(), {
    ...options,
    hour12: options.hour ? getHour12Option(preference) : options.hour12,
  });
};

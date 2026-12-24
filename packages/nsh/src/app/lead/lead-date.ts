import { useUIStore } from "@/stores/useUIStore";

import { currentIntlLocale } from "../../lib/i18n";
import { dateToLocaleDateString } from "../../lib/i18n/intl";
import { formatTimeForPreference } from "../../lib/timeFormat";
import { track } from "../../state/bind";

function dayOf(date: Date): string {
  const locale = currentIntlLocale();
  if (!locale.startsWith("en")) return dateToLocaleDateString(date, locale, { day: "numeric", month: "short", year: "numeric" });
  const month = dateToLocaleDateString(date, locale, { month: "short" });
  return `${date.getDate()} ${month === "Sep" ? "Sept" : month} ${date.getFullYear()}`;
}

export function leadDate(at: number): string {
  const date = new Date(at);
  if (!Number.isFinite(date.getTime())) return "";
  return `${dayOf(date)}, ${formatTimeForPreference(date, track(useUIStore).timeFormatPreference)}`;
}

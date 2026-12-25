import { INTL_DATA } from "./data.generated";
import type { LocaleTable, TagEntry } from "./data";

export type ResolvedLocale = { tag: string; entry: TagEntry; table: LocaleTable; language: string };

const resolved = new Map<string, ResolvedLocale>();

let defaultTag: () => string = () => "en-US";

export function setDefaultIntlTag(read: () => string): void {
  defaultTag = read;
}

function lookup(tag: string): string | undefined {
  if (tag in INTL_DATA.tags) return tag;
  const lower = tag.toLowerCase();
  const exact = Object.keys(INTL_DATA.tags).find((known) => known.toLowerCase() === lower);
  if (exact) return exact;
  const subtags = lower.split(/[-_]/);
  const language = subtags[0];
  if (language === "zh" && subtags.some((subtag) => subtag === "hant" || subtag === "tw" || subtag === "hk" || subtag === "mo")) return "zh-TW";
  const known = Object.keys(INTL_DATA.tags);
  return known.find((candidate) => candidate.toLowerCase() === language)
    ?? known.find((candidate) => candidate.toLowerCase().split("-")[0] === language);
}

export function resolveLocale(locales: string | readonly string[] | undefined): ResolvedLocale {
  const requested = locales === undefined ? [] : [locales].flat();
  const tag = requested.map(lookup).find((known) => known !== undefined) ?? lookup(defaultTag()) ?? "en-US";
  let entry = resolved.get(tag);
  if (!entry) {
    const tagEntry = INTL_DATA.tags[tag];
    const table: LocaleTable = JSON.parse(INTL_DATA.tables[tagEntry.table]);
    entry = { tag, entry: tagEntry, table, language: tagEntry.plural.split("-")[0] };
    resolved.set(tag, entry);
  }
  return entry;
}

export function namesAt(index: number): string[] {
  return INTL_DATA.pool[index];
}

export function skeletonIndex(key: string): number {
  return INTL_DATA.skeletons.indexOf(key);
}

export function rangeSkeletonIndex(key: string): number {
  return INTL_DATA.rangeSkeletons.indexOf(key);
}

export function localizeDigits(text: string, digits: string | null): string {
  if (!digits) return text;
  const map = Array.from(digits);
  return text.replace(/[0-9]/g, (digit) => map[Number(digit)]);
}

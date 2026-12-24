export type Grouping = { primary: number; secondary: number; minGrouping: number };

export type StylePatterns = { positive: string; negative: string; grouping: Grouping };

export type PluralPatterns = Record<string, string>;

export type CompactEntry = { digits: number; patterns: PluralPatterns };

export type ListPatterns = { pair: string; start: string; middle: string; end: string };

export type RelativeUnit = {
  past: PluralPatterns;
  future: PluralPatterns;
  words: Record<string, string>;
};

export type LocaleTable = {
  digits: string | null;
  symbols: { decimal: string; group: string; nan: string; infinity: string; negativeInfinity: string };
  decimal: StylePatterns;
  percent: StylePatterns;
  compact: CompactEntry[];
  currencies: Record<string, StylePatterns & { fractionDigits: number; compact: CompactEntry[] }>;
  units: Record<string, PluralPatterns>;
  relative: Record<string, RelativeUnit>;
  list: Record<string, Record<string, ListPatterns>>;
  languages: Record<string, string>;
  dates: string[][];
  ranges: Record<"day" | "month" | "year", string[]>[];
};

export type TagEntry = { resolved: string; plural: string; table: string };

export type IntlData = {
  source: { electron: string; chrome: string; icu: string; cldr: string };
  skeletons: string[];
  rangeSkeletons: string[];
  tags: Record<string, TagEntry>;
  tables: Record<string, LocaleTable>;
  pool: string[][];
};

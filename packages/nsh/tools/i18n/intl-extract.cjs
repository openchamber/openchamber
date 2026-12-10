// Runs under Electron's own Node (ELECTRON_RUN_AS_NODE), which formats
// with the ICU and CLDR data the React app's renderer uses, and prints the
// formatting tables the NSH app formats with (src/lib/i18n/intl) as JSON.
// `intl.mjs` starts it; see DOCUMENTATION.md, *Formatting*.
//
// A table is read from what Intl writes (formatToParts), not from CLDR's
// files, so a language Electron's ICU lacks (Galician) formats in the NSH
// app as it does in the React app: as English.
'use strict';

const { DATE_SHAPES, LOCALE_TAGS, UNITS, CURRENCIES, RELATIVE_UNITS } = JSON.parse(process.argv[2]);

const NUMERIC = new Set(['integer', 'group', 'decimal', 'fraction']);

const fail = (message) => {
  throw new Error(message);
};

// A number's parts as a pattern: the run of digits and separators is `{n}`,
// every other part is kept as written.
const numberPattern = (parts) => {
  let out = '';
  let inNumber = false;
  for (const part of parts) {
    if (NUMERIC.has(part.type)) {
      if (!inNumber) out += '{n}';
      inNumber = true;
    } else {
      inNumber = false;
      out += part.value;
    }
  }
  return out;
};

const digitsOf = (tag) => {
  const parts = new Intl.NumberFormat(tag, { useGrouping: false }).formatToParts(1234567890);
  const value = parts.filter((part) => part.type === 'integer').map((part) => part.value).join('');
  const chars = Array.from(value);
  const digits = [chars[9], ...chars.slice(0, 9)].join('');
  return digits === '0123456789' ? null : digits;
};

// `scale` reads a style that multiplies (percent: 100) at the number it shows.
const grouping = (tag, options, scale = 1) => {
  const parts = new Intl.NumberFormat(tag, options).formatToParts(1234567890 / scale);
  const integers = parts.filter((part) => part.type === 'integer').map((part) => Array.from(part.value).length);
  const groupsOf = (value) => new Intl.NumberFormat(tag, options).formatToParts(value / scale).filter((part) => part.type === 'group').length;
  return {
    primary: integers.length > 1 ? integers[integers.length - 1] : 0,
    secondary: integers.length > 2 ? integers[integers.length - 2] : (integers.length > 1 ? integers[integers.length - 1] : 0),
    minGrouping: groupsOf(1234) > 0 ? 1 : groupsOf(12345) > 0 ? 2 : 3,
  };
};

const symbolsOf = (tag) => {
  const parts = new Intl.NumberFormat(tag).formatToParts(-1234567.5);
  const find = (type) => parts.find((part) => part.type === type)?.value ?? null;
  const special = (value) => new Intl.NumberFormat(tag).format(value);
  return {
    decimal: find('decimal'),
    group: find('group'),
    nan: special(Number.NaN),
    infinity: special(Number.POSITIVE_INFINITY),
    negativeInfinity: special(Number.NEGATIVE_INFINITY),
  };
};

// The positive and negative pattern of a style.
const stylePatterns = (tag, options, scale = 1) => {
  const format = new Intl.NumberFormat(tag, options);
  return {
    positive: numberPattern(format.formatToParts(1234.5)),
    negative: numberPattern(format.formatToParts(-1234.5)),
    grouping: grouping(tag, options, scale),
  };
};

// Patterns by plural category collapse to one (`*`, `-*` for negative
// numbers) when every category writes the same.
const collapse = (byCategory) => {
  const out = {};
  for (const negative of [false, true]) {
    const entries = Object.entries(byCategory).filter(([key]) => key.startsWith('-') === negative);
    const values = new Set(entries.map(([, value]) => value));
    if (values.size === 1) out[negative ? '-*' : '*'] = entries[0][1];
    else for (const [key, value] of entries) out[key] = value;
  }
  return out;
};

const SAMPLES = [
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 19, 20, 21, 22, 23, 25, 99, 100, 101, 102, 103, 111, 112,
  1000, 1000000, 0.5, 1.5, 2.5, 0.1, 1.1, 2.1, 1.25,
];

// Per plural category, the pattern a counted style writes.
const pluralPatterns = (tag, format, pluralRules, values = SAMPLES) => {
  const byCategory = {};
  for (const value of values) {
    for (const sign of [1, -1]) {
      const number = value * sign;
      const category = pluralRules.select(number);
      const key = sign > 0 ? category : `-${category}`;
      const pattern = numberPattern(format.formatToParts(number));
      if (byCategory[key] !== undefined && byCategory[key] !== pattern) {
        fail(`${tag}: ${key} reads both ${JSON.stringify(byCategory[key])} and ${JSON.stringify(pattern)}`);
      }
      byCategory[key] = pattern;
    }
  }
  return collapse(byCategory);
};

// The plural of a compact number is the shown number's (`1,5 million`,
// `2 millions`): ICU does not apply CLDR's exponent operand here.
const compactCategory = (tag, shown) => new Intl.PluralRules(tag).select(shown);

// The number a compact form shows; a form without digits (French `mille`)
// is the one for exactly 1.
const shownNumber = (parts) => (parts.some((part) => part.type === 'integer') ? Number(parts
  .filter((part) => part.type === 'integer' || part.type === 'fraction' || part.type === 'decimal')
  .map((part) => (part.type === 'decimal' ? '.' : part.value))
  .join('')) : 1);

// Numbers with `digits` integer digits, as a compact form shows them,
// enough to meet every plural category: all of them up to three digits
// (and the decimals of one digit), a thousand spread over the range above.
const compactShown = (digits) => {
  const low = 10 ** (digits - 1);
  if (digits > 3) return Array.from({ length: 1000 }, (_, index) => low + index * Math.max(1, Math.floor((9 * low) / 1000)) + (index % 10));
  const integers = Array.from({ length: 9 * low }, (_, index) => low + index);
  return digits === 1 ? [...integers, ...Array.from({ length: 89 }, (_, index) => Math.round((1.1 + index * 0.1) * 10) / 10)] : integers;
};

// Compact notation: per power of ten, how many digits it shows (the rest
// is the unit, `K`), and the pattern for each plural category, with the
// plural taken as ICU takes it, from the shown number and its exponent.
const compactTable = (tag, options) => {
  const format = new Intl.NumberFormat(tag, { notation: 'compact', ...options });
  const table = [];
  for (let magnitude = 0; magnitude <= 17; magnitude += 1) {
    const base = 10 ** magnitude;
    const shown = format.formatToParts(base).filter((part) => part.type === 'integer').map((part) => part.value).join('');
    const digits = Math.max(1, Array.from(shown).length);
    const entry = { digits, patterns: {} };
    const scale = 10 ** (magnitude - digits + 1);
    for (const shownValue of compactShown(digits)) {
      const value = Math.round(shownValue * scale * 1000) / 1000;
      if (Math.floor(Math.log10(value)) !== magnitude) continue;
      for (const sign of [1, -1]) {
        const shown = shownNumber(format.formatToParts(value));
        const category = shown === 1 ? '=1' : compactCategory(tag, shown);
        const key = sign > 0 ? category : `-${category}`;
        const pattern = numberPattern(format.formatToParts(sign * value));
        if (entry.patterns[key] !== undefined && entry.patterns[key] !== pattern) {
          fail(`${tag} compact 1e${magnitude}: ${key} reads both ${JSON.stringify(entry.patterns[key])} and ${JSON.stringify(pattern)}`);
        }
        entry.patterns[key] = pattern;
      }
    }
    entry.patterns = collapse(entry.patterns);
    table.push(entry);
  }
  return table;
};

const relativeTable = (tag) => {
  const always = new Intl.RelativeTimeFormat(tag, { numeric: 'always' });
  const auto = new Intl.RelativeTimeFormat(tag, { numeric: 'auto' });
  const pluralRules = new Intl.PluralRules(tag);
  const table = {};
  for (const unit of RELATIVE_UNITS) {
    const past = {};
    const future = {};
    for (const value of SAMPLES) {
      const category = pluralRules.select(value);
      const pastPattern = numberPattern(always.formatToParts(-value, unit));
      const futurePattern = numberPattern(always.formatToParts(value, unit));
      if (past[category] !== undefined && past[category] !== pastPattern) fail(`${tag} ${unit}: past ${category} differs`);
      if (future[category] !== undefined && future[category] !== futurePattern) fail(`${tag} ${unit}: future ${category} differs`);
      past[category] = pastPattern;
      future[category] = futurePattern;
    }
    for (const map of [past, future]) {
      const collapsed = collapse(map);
      for (const key of Object.keys(map)) delete map[key];
      Object.assign(map, collapsed);
    }
    const words = {};
    for (const value of [-2, -1, 0, 1, 2]) {
      const text = auto.format(value, unit);
      if (text !== always.format(value, unit)) words[value] = text;
    }
    if (auto.format(-0, unit) !== always.format(-0, unit)) words['-0'] = auto.format(-0, unit);
    table[unit] = { past, future, words };
  }
  return table;
};

const listTable = (tag) => {
  const table = {};
  for (const type of ['conjunction', 'disjunction', 'unit']) {
    table[type] = {};
    for (const style of ['long', 'short', 'narrow']) {
      const format = new Intl.ListFormat(tag, { type, style });
      const between = (items) => {
        const parts = format.formatToParts(items);
        return items.slice(1).map((item) => {
          const at = parts.findIndex((part) => part.type === 'element' && part.value === item);
          return at > 0 && parts[at - 1].type === 'literal' ? parts[at - 1].value : '';
        });
      };
      const [pair] = between(['x', 'y']);
      const [start, end] = between(['x', 'y', 'z']);
      const [, middle] = between(['x', 'y', 'z', 'w']);
      table[type][style] = { pair, start, middle, end };
    }
  }
  return table;
};

// Date shapes ---------------------------------------------------------------

const PROBE = (month, day, hour, minute, second) => new Date(Date.UTC(2026, month, day, hour, minute, second));

// The pattern of a shape: its parts in order, each field with how it is
// written (numeric, 2-digit, or names read per value), the literals as
// they are. Fields come from a date in UTC so the probe's values are known.
// Lists of names (months, weekdays, day periods) are kept once and named
// by their index in `pool`.
const pool = [];
const pooled = new Map();
const intern = (names) => {
  const key = JSON.stringify(names);
  if (!pooled.has(key)) {
    pooled.set(key, pool.length);
    pool.push(names);
  }
  return pooled.get(key);
};

const datePattern = (tag, shape) => {
  const options = { ...shape, timeZone: 'UTC' };
  const format = new Intl.DateTimeFormat(tag, options);
  const resolved = format.resolvedOptions();
  const sample = format.formatToParts(PROBE(0, 5, 3, 4, 5));
  const late = format.formatToParts(PROBE(10, 25, 15, 34, 45));
  if (sample.length !== late.length || sample.some((part, index) => part.type !== late[index].type)) {
    fail(`${tag} ${JSON.stringify(shape)}: the parts change with the date`);
  }
  const tokens = [];
  for (const [index, part] of sample.entries()) {
    if (part.type === 'literal') {
      if (late[index].value !== part.value) fail(`${tag} ${JSON.stringify(shape)}: literal ${JSON.stringify(part.value)} changes with the date`);
      tokens.push(`'${part.value}`);
      continue;
    }
    const width = (value) => (value.length === 2 ? 2 : 1);
    const twice = (letter, count) => letter.repeat(count);
    if (part.type === 'month') {
      const names = Array.from({ length: 12 }, (_, month) => format.formatToParts(PROBE(month, 5, 3, 4, 5)).find((p) => p.type === 'month').value);
      tokens.push(names.every((name, month) => /^\d+$/.test(name) && Number(name) === month + 1) ? twice('M', width(names[0])) : `M#${intern(names)}`);
    } else if (part.type === 'weekday') {
      tokens.push(`E#${intern(Array.from({ length: 7 }, (_, day) => format.formatToParts(PROBE(1, 1 + day, 3, 4, 5)).find((p) => p.type === 'weekday').value))}`);
    } else if (part.type === 'dayPeriod') {
      tokens.push(`a#${intern(Array.from({ length: 24 }, (_, hour) => format.formatToParts(PROBE(0, 5, hour, 4, 5)).find((p) => p.type === 'dayPeriod').value))}`);
    } else if (part.type === 'year') {
      tokens.push(part.value.length === 2 ? 'yy' : 'y');
    } else if (part.type === 'day' || part.type === 'minute' || part.type === 'second') {
      tokens.push(twice(part.type[0], width(part.value)));
    } else if (part.type === 'hour') {
      const letter = { h11: 'K', h12: 'h', h23: 'H', h24: 'k' }[resolved.hourCycle] ?? fail(`${tag}: no hour cycle`);
      tokens.push(twice(letter, width(part.value)));
    } else {
      fail(`${tag} ${JSON.stringify(shape)}: no support for the ${part.type} part`);
    }
  }
  return [resolved.hourCycle ?? '', ...tokens];
};

// A shape's key, as src/lib/i18n/intl/date-time-format.ts writes it.
const SHAPE_FIELDS = ['weekday', 'year', 'month', 'day', 'hour', 'minute', 'second', 'dateStyle', 'timeStyle', 'hour12'];
const shapeKey = (shape) => SHAPE_FIELDS.filter((field) => shape[field] !== undefined).map((field) => `${field}=${shape[field]}`).join(',');

// Reads one table per locale tag; tags whose tables are equal share one.
const tables = {};
const tags = {};
const seen = new Map();
for (const tag of LOCALE_TAGS) {
  const pluralRules = new Intl.PluralRules(tag);
  const numberFormatOf = (options) => new Intl.NumberFormat(tag, options);
  const units = {};
  for (const unit of UNITS) {
    for (const unitDisplay of ['short', 'narrow']) {
      units[`${unit}:${unitDisplay}`] = pluralPatterns(tag, numberFormatOf({ style: 'unit', unit, unitDisplay, maximumFractionDigits: 2 }), pluralRules);
    }
  }
  const currencies = {};
  for (const currency of CURRENCIES) {
    for (const currencyDisplay of ['symbol']) {
      currencies[`${currency}:${currencyDisplay}`] = {
        ...stylePatterns(tag, { style: 'currency', currency, currencyDisplay }),
        fractionDigits: numberFormatOf({ style: 'currency', currency }).resolvedOptions().maximumFractionDigits,
        compact: compactTable(tag, { style: 'currency', currency, currencyDisplay }),
      };
    }
  }
  const dates = DATE_SHAPES.map((shape) => datePattern(tag, shape));
  const table = {
    digits: digitsOf(tag),
    symbols: symbolsOf(tag),
    decimal: stylePatterns(tag, {}),
    percent: stylePatterns(tag, { style: 'percent' }, 100),
    compact: compactTable(tag, { compactDisplay: 'short' }),
    currencies,
    units,
    relative: relativeTable(tag),
    list: listTable(tag),
    dates,
  };
  const key = JSON.stringify(table);
  if (!seen.has(key)) {
    seen.set(key, tag);
    tables[tag] = table;
  }
  tags[tag] = {
    resolved: new Intl.NumberFormat(tag).resolvedOptions().locale,
    plural: pluralRules.resolvedOptions().locale,
    table: seen.get(key),
  };
}

process.stdout.write(JSON.stringify({
  source: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    icu: process.versions.icu,
    cldr: process.versions.cldr,
  },
  shapes: DATE_SHAPES.map(shapeKey),
  tags,
  tables,
  pool,
}));

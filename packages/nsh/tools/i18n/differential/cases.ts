export const LOCALES = ['en', 'de', 'fr', 'nl', 'zh-CN', 'zh-TW', 'uk', 'es', 'pt-BR', 'ko', 'pl', 'ja', 'tr', 'ar', 'he', 'it', 'gl'] as const;

export type CaseLocale = (typeof LOCALES)[number];

export type NumberCaseOptions = {
  style?: 'percent' | 'currency' | 'unit';
  currency?: string;
  unit?: string;
  unitDisplay?: 'short';
  notation?: 'compact';
  minimumFractionDigits?: number;
  maximumFractionDigits?: number;
};

export type DateCaseOptions = {
  weekday?: 'short';
  year?: 'numeric';
  month?: 'numeric' | 'short' | 'long';
  day?: 'numeric';
  hour?: 'numeric' | '2-digit';
  minute?: '2-digit';
  second?: '2-digit';
  dateStyle?: 'medium';
  timeStyle?: 'short';
  hour12?: boolean;
  timeZone?: string;
};

export type DateCall = 'format' | 'date' | 'time' | 'all';

export type TimePreference = 'auto' | '12h' | '24h';

export type TimeCaseOptions = { precision?: 'second'; hour?: '2-digit' };

export type RelativeCaseUnit = 'minute' | 'hour' | 'day' | 'week' | 'month' | 'year';

export type TranslationCaseParams = { agent?: string; version?: string; percent?: string; taskName?: string; count?: number };

export type CaseCall<Key extends string = string> =
  | { fn: 'number'; args: [options: NumberCaseOptions | null, value: number] }
  | { fn: 'date'; args: [options: DateCaseOptions | null, call: DateCall, time: number] }
  | { fn: 'formatMoney'; args: [value: number] }
  | { fn: 'formatCompactNumber'; args: [value: number] }
  | { fn: 'formatRetryCountdown'; args: [seconds: number] }
  | { fn: 'formatTimeForPreference'; args: [time: number, preference: TimePreference, options: TimeCaseOptions] }
  | { fn: 'formatDateTimeForPreference'; args: [time: number, preference: TimePreference, options: DateCaseOptions] }
  | { fn: 'relative'; args: [options: { numeric: 'always' | 'auto' }, value: number, unit: RelativeCaseUnit] }
  | { fn: 'applyPlural'; args: [key: Key, count: number] }
  | { fn: 'plural'; args: [value: number] }
  | { fn: 'list'; args: [options: { type: 'conjunction' | 'disjunction' }, items: string[]] }
  | { fn: 't'; args: [key: Key, params: TranslationCaseParams | null] };

export type Case<Key extends string = string> = { id: string; group: string; locale: CaseLocale } & CaseCall<Key>;

export type CaseLists = { headline: Case[]; sweep: Case[] };

function prng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NUMBER_VALUES = [0, 1, 2, 3, 5, 7, 11, 21, 22, 25, 101, 999, 1000, 1234, 1500, 9999, 12345, 99999, 123456, 999999, 1234567, 15000000, 999999999, 1.5, 0.5, 0.05, 0.004, 0.0105, 12.345, 2.675, 1.005, -3, -1234.5, -0.001];

const NUMBER_OPTIONS: Array<[name: string, options: NumberCaseOptions | null, passedBy: string]> = [
  ['toLocaleString', null, 'ContextSidebarTab, WorkStatusTelemetrySection'],
  ['decimal max1', { maximumFractionDigits: 1 }, 'UsageStatsView, DockerSetupNotice'],
  ['decimal 2/2', { minimumFractionDigits: 2, maximumFractionDigits: 2 }, 'WorkStatusGuestView'],
  ['compact', { notation: 'compact' }, 'SkillsCatalogPage'],
  ['compact max1', { notation: 'compact', maximumFractionDigits: 1 }, 'UsageStatsView'],
  ['percent max1', { style: 'percent', maximumFractionDigits: 1 }, 'UsageStatsView, CompactionSettings'],
  ['usd', { style: 'currency', currency: 'USD' }, 'ConsoleBudgetsSection, quota utils'],
  ['usd max2', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }, 'UsageStatsView'],
  ['usd 2/4', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 4 }, 'ModelPickerList, modelControlsFormat'],
  ['usd compact max1', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1 }, 'UsageStatsView'],
  ['megabyte', { style: 'unit', unit: 'megabyte', maximumFractionDigits: 1 }, 'MessageSearchSettings'],
  ['ms short', { style: 'unit', unit: 'millisecond', unitDisplay: 'short', maximumFractionDigits: 0 }, 'UsageStatsView'],
  ['s short', { style: 'unit', unit: 'second', unitDisplay: 'short', maximumFractionDigits: 1 }, 'UsageStatsView'],
  ['min short', { style: 'unit', unit: 'minute', unitDisplay: 'short', maximumFractionDigits: 0 }, 'UsageStatsView'],
];

const DATE_OPTIONS: Array<[name: string, options: DateCaseOptions | null, call: DateCall, passedBy: string]> = [
  ['release date', { year: 'numeric', month: 'short', day: 'numeric' }, 'format', 'releaseNotes, TimelineDialog'],
  ['short day', { month: 'short', day: 'numeric' }, 'format', 'commandPaletteMessages'],
  ['month year', { month: 'long', year: 'numeric' }, 'format', 'date-time'],
  ['weekday', { weekday: 'short' }, 'format', 'useCalendarPreferences'],
  ['medium', { dateStyle: 'medium' }, 'format', 'ConnectedDevicesList, ProviderAccounts'],
  ['medium short', { dateStyle: 'medium', timeStyle: 'short' }, 'format', 'SpaceAccessDialog'],
  ['medium short 12h', { dateStyle: 'medium', timeStyle: 'short', hour12: true }, 'format', 'PasskeySettings'],
  ['medium short 24h', { dateStyle: 'medium', timeStyle: 'short', hour12: false }, 'format', 'PasskeySettings'],
  ['short time', { timeStyle: 'short' }, 'format', 'SpaceAccessDialog'],
  ['hh:mm', { hour: '2-digit', minute: '2-digit' }, 'format', 'workflowRunLabels, recipientTime'],
  ['hh:mm:ss', { hour: '2-digit', minute: '2-digit', second: '2-digit' }, 'format', 'WorkflowScriptView'],
  ['weekday hh:mm', { weekday: 'short', hour: '2-digit', minute: '2-digit' }, 'format', 'SavedWorkflowsView'],
  ['day hh:mm', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }, 'format', 'SavedWorkflowWebhook'],
  ['day long', { day: 'numeric', month: 'long' }, 'format', 'MemorySection'],
  ['month short', { month: 'short' }, 'all', 'timeFormat (chat), exportSession'],
  ['date default', null, 'date', 'RecoveryKitPanel'],
  ['all default', null, 'all', 'WorkStatusUsageSection'],
  ['time h:mm', { hour: 'numeric', minute: '2-digit' }, 'time', 'WorkingPlaceholder, knowledgeFormat'],
  ['timeline utc', { month: 'short', day: 'numeric', timeZone: 'UTC' }, 'format', 'timelineDates'],
  ['timeline utc year', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }, 'format', 'timelineDates, UsageStatsView'],
  ['month year utc', { month: 'short', year: 'numeric', timeZone: 'UTC' }, 'format', 'modelControlsFormat'],
];

const TIME_PREFERENCES: readonly TimePreference[] = ['auto', '12h', '24h'];

const ALWAYS_UNITS: readonly RelativeCaseUnit[] = ['minute', 'hour', 'day'];

const AUTO_UNITS: readonly RelativeCaseUnit[] = ['day', 'week', 'month', 'year', 'hour'];

const PLURAL_KEYS = ['chat.agentStatus.read.count', 'chat.agentStatus.edit.count', 'chat.agentStatus.command.count', 'chat.agentStatus.delegate.count'];

const T_CASES: Array<[key: string, params: TranslationCaseParams | null]> = [
  ['chat.chatInput.agentStatus.selected', { agent: 'Build' }],
  ['aboutDialog.appVersionLabel', { version: '1.9.0' }],
  ['contextSidebar.context.percentUsed', { percent: '42%' }],
  ['sessions.scheduledTasks.dialog.actions.openSessionAria', { taskName: 'Nightly عربى' }],
  ['quota.value.requests', { count: 1234 }],
  ['common.language.ukrainian', null],
  ['chat.agentStatus.read.count', null],
];

export function buildCases(): CaseLists {
  const random = prng(20261210);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)];
  const anyTime = () => Math.floor(Date.UTC(2024, 0, 1) + random() * (Date.UTC(2027, 11, 31) - Date.UTC(2024, 0, 1)));
  const sweep: Case[] = [];
  let counter = 0;
  const add = (list: Case[], group: string, locale: CaseLocale, call: CaseCall) => {
    counter += 1;
    list.push({ id: `${group}#${counter}`, group, locale, ...call });
  };

  for (const locale of LOCALES) {
    for (const [name, options] of NUMBER_OPTIONS) {
      for (const value of NUMBER_VALUES) add(sweep, `number ${name}`, locale, { fn: 'number', args: [options, value] });
    }
    for (const value of [0, 0.004, 0.5, 1.5, 12.3456, 1234.5]) add(sweep, 'formatMoney', locale, { fn: 'formatMoney', args: [value] });
    for (const value of [0, 999, 1234, 15400, 999999, 2500000, -4200]) add(sweep, 'formatCompactNumber', locale, { fn: 'formatCompactNumber', args: [value] });
    for (const seconds of [0, 5, 59, 61, 3600, 3725, 86400, 90061]) add(sweep, 'formatRetryCountdown', locale, { fn: 'formatRetryCountdown', args: [seconds] });
    for (const [name, options, call] of DATE_OPTIONS) {
      for (let index = 0; index < 6; index += 1) add(sweep, `date ${name}`, locale, { fn: 'date', args: [options, call, anyTime()] });
    }
    for (let index = 0; index < 24; index += 1) {
      const time = Date.UTC(2026, 6, 1 + index, index, 7 + index, 9);
      for (const preference of TIME_PREFERENCES) {
        add(sweep, 'formatTimeForPreference', locale, { fn: 'formatTimeForPreference', args: [time, preference, {}] });
        add(sweep, 'formatTimeForPreference second', locale, { fn: 'formatTimeForPreference', args: [time, preference, { precision: 'second' }] });
        add(sweep, 'formatTimeForPreference 2-digit', locale, { fn: 'formatTimeForPreference', args: [time, preference, { hour: '2-digit' }] });
      }
    }
    for (let index = 0; index < 4; index += 1) {
      for (const preference of TIME_PREFERENCES) {
        add(sweep, 'formatDateTimeForPreference context', locale, { fn: 'formatDateTimeForPreference', args: [anyTime(), preference, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }] });
        add(sweep, 'formatDateTimeForPreference quota', locale, { fn: 'formatDateTimeForPreference', args: [anyTime(), preference, { month: 'short', day: 'numeric', weekday: 'short', hour: 'numeric', minute: '2-digit' }] });
        add(sweep, 'formatDateTimeForPreference week', locale, { fn: 'formatDateTimeForPreference', args: [anyTime(), preference, { weekday: 'short', hour: 'numeric', minute: '2-digit' }] });
      }
    }
    for (const unit of ALWAYS_UNITS) {
      for (const value of [1, 2, 3, 5, 11, 21, 24, 100]) add(sweep, 'relative always', locale, { fn: 'relative', args: [{ numeric: 'always' }, value, unit] });
    }
    for (const unit of AUTO_UNITS) {
      for (const value of [-2, -1, 0, 1, 2, -3, 4]) add(sweep, 'relative auto', locale, { fn: 'relative', args: [{ numeric: 'auto' }, value, unit] });
    }
    for (const key of PLURAL_KEYS) {
      for (const count of [2, 3, 4, 5, 11, 21, 22, 101, 1000, 1234]) add(sweep, 'applyPlural', locale, { fn: 'applyPlural', args: [key, count] });
    }
    for (const value of [0, 1, 2, 3, 4, 5, 6, 11, 12, 14, 21, 22, 25, 100, 101, 102, 111, 1000000, 0.5, 1.5, 2.25]) add(sweep, 'plural', locale, { fn: 'plural', args: [value] });
    for (const items of [['Ivy', 'hielo'], ['Ana', 'Iván', 'Óscar'], ['tea', 'coffee', 'juice', 'otro'], ['שלום', 'עולם'], ['אחד', 'Bob']]) {
      add(sweep, 'list and', locale, { fn: 'list', args: [{ type: 'conjunction' }, items] });
      add(sweep, 'list or', locale, { fn: 'list', args: [{ type: 'disjunction' }, items] });
    }
    for (const [key, params] of T_CASES) add(sweep, 't', locale, { fn: 't', args: [key, params] });
  }

  const headline: Case[] = [];
  const groups = new Map<string, Case[]>();
  for (const entry of sweep) {
    const list = groups.get(entry.group) ?? [];
    list.push(entry);
    groups.set(entry.group, list);
  }
  const order = [...groups.keys()];
  const used = new Set<string>();
  let round = 0;
  while (headline.length < 200) {
    for (const group of order) {
      const list = groups.get(group) ?? [];
      const candidates = list.filter((entry) => !used.has(entry.id) && entry.locale === LOCALES[(round + order.indexOf(group)) % LOCALES.length]);
      if (candidates.length > 0 && headline.length < 200) {
        const chosen = pick(candidates);
        used.add(chosen.id);
        headline.push(chosen);
      }
    }
    round += 1;
  }
  return { headline, sweep };
}

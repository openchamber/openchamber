// The cases of the differential run: the same list feeds the React runner
// (under Electron) and the NSH test, which reads them from the fixture the
// runner writes. Each case names the React function (or the exact Intl call
// a React component makes) and its arguments.

export type Case = {
  id: string;
  group: string;
  locale: string;
  fn: string;
  args: unknown[];
};

export const LOCALES = ['en', 'de', 'fr', 'nl', 'zh-CN', 'zh-TW', 'uk', 'es', 'pt-BR', 'ko', 'pl', 'ja', 'tr', 'ar', 'he', 'it', 'gl'] as const;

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

// Option sets the React app passes, with the file that passes them.
const NUMBER_SHAPES: Array<[string, Record<string, unknown> | undefined, string]> = [
  ['toLocaleString', undefined, 'ContextSidebarTab, WorkStatusTelemetrySection'],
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

const DATE_SHAPES: Array<[string, Record<string, unknown> | undefined, 'format' | 'date' | 'time' | 'all', string]> = [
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
  ['date default', undefined, 'date', 'RecoveryKitPanel'],
  ['all default', undefined, 'all', 'WorkStatusUsageSection'],
  ['time h:mm', { hour: 'numeric', minute: '2-digit' }, 'time', 'WorkingPlaceholder, knowledgeFormat'],
  ['timeline utc', { month: 'short', day: 'numeric', timeZone: 'UTC' }, 'format', 'timelineDates'],
  ['timeline utc year', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }, 'format', 'timelineDates, UsageStatsView'],
  ['month year utc', { month: 'short', year: 'numeric', timeZone: 'UTC' }, 'format', 'modelControlsFormat'],
];

const PLURAL_KEYS = ['chat.agentStatus.read.count', 'chat.agentStatus.edit.count', 'chat.agentStatus.command.count', 'chat.agentStatus.delegate.count'];

const T_CASES: Array<[string, Record<string, unknown> | undefined]> = [
  ['chat.chatInput.agentStatus.selected', { agent: 'Build' }],
  ['aboutDialog.appVersionLabel', { version: '1.9.0' }],
  ['contextSidebar.context.percentUsed', { percent: '42%' }],
  ['sessions.scheduledTasks.dialog.actions.openSessionAria', { taskName: 'Nightly عربى' }],
  ['quota.value.requests', { count: 1234 }],
  ['common.language.ukrainian', undefined],
  ['chat.agentStatus.read.count', undefined],
];

export function buildCases(): { headline: Case[]; sweep: Case[] } {
  const random = prng(20261210);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)];
  const anyTime = () => Math.floor(Date.UTC(2024, 0, 1) + random() * (Date.UTC(2027, 11, 31) - Date.UTC(2024, 0, 1)));
  const sweep: Case[] = [];
  let counter = 0;
  const add = (list: Case[], group: string, locale: string, fn: string, args: unknown[]) => {
    counter += 1;
    list.push({ id: `${group}#${counter}`, group, locale, fn, args });
  };

  for (const locale of LOCALES) {
    for (const [name, options] of NUMBER_SHAPES) {
      for (const value of NUMBER_VALUES) add(sweep, `number ${name}`, locale, 'number', [options, value]);
    }
    for (const value of [0, 0.004, 0.5, 1.5, 12.3456, 1234.5]) add(sweep, 'formatMoney', locale, 'formatMoney', [value]);
    for (const value of [0, 999, 1234, 15400, 999999, 2500000, -4200]) add(sweep, 'formatCompactNumber', locale, 'formatCompactNumber', [value]);
    for (const seconds of [0, 5, 59, 61, 3600, 3725, 86400, 90061]) add(sweep, 'formatRetryCountdown', locale, 'formatRetryCountdown', [seconds]);
    for (const [name, options, kind] of DATE_SHAPES) {
      for (let index = 0; index < 6; index += 1) add(sweep, `date ${name}`, locale, 'date', [options, kind, anyTime()]);
    }
    for (let index = 0; index < 24; index += 1) {
      const time = Date.UTC(2026, 6, 1 + index, index, 7 + index, 9);
      for (const preference of ['auto', '12h', '24h']) {
        add(sweep, 'formatTimeForPreference', locale, 'formatTimeForPreference', [time, preference, {}]);
        add(sweep, 'formatTimeForPreference second', locale, 'formatTimeForPreference', [time, preference, { precision: 'second' }]);
        add(sweep, 'formatTimeForPreference 2-digit', locale, 'formatTimeForPreference', [time, preference, { hour: '2-digit' }]);
      }
    }
    for (let index = 0; index < 4; index += 1) {
      for (const preference of ['auto', '12h', '24h']) {
        add(sweep, 'formatDateTimeForPreference context', locale, 'formatDateTimeForPreference', [anyTime(), preference, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }]);
        add(sweep, 'formatDateTimeForPreference quota', locale, 'formatDateTimeForPreference', [anyTime(), preference, { month: 'short', day: 'numeric', weekday: 'short', hour: 'numeric', minute: '2-digit' }]);
        add(sweep, 'formatDateTimeForPreference week', locale, 'formatDateTimeForPreference', [anyTime(), preference, { weekday: 'short', hour: 'numeric', minute: '2-digit' }]);
      }
    }
    for (const unit of ['minute', 'hour', 'day']) {
      for (const value of [1, 2, 3, 5, 11, 21, 24, 100]) add(sweep, 'relative always', locale, 'relative', [{ numeric: 'always' }, value, unit]);
    }
    for (const unit of ['day', 'week', 'month', 'year', 'hour']) {
      for (const value of [-2, -1, 0, 1, 2, -3, 4]) add(sweep, 'relative auto', locale, 'relative', [{ numeric: 'auto' }, value, unit]);
    }
    for (const key of PLURAL_KEYS) {
      for (const count of [2, 3, 4, 5, 11, 21, 22, 101, 1000, 1234]) add(sweep, 'applyPlural', locale, 'applyPlural', [key, count]);
    }
    for (const value of [0, 1, 2, 3, 4, 5, 6, 11, 12, 14, 21, 22, 25, 100, 101, 102, 111, 1000000, 0.5, 1.5, 2.25]) add(sweep, 'plural', locale, 'plural', [value]);
    for (const items of [['Ivy', 'hielo'], ['Ana', 'Iván', 'Óscar'], ['tea', 'coffee', 'juice', 'otro'], ['שלום', 'עולם'], ['אחד', 'Bob']]) {
      add(sweep, 'list and', locale, 'list', [{ type: 'conjunction' }, items]);
      add(sweep, 'list or', locale, 'list', [{ type: 'disjunction' }, items]);
    }
    for (const [key, params] of T_CASES) add(sweep, 't', locale, 't', [key, params]);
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

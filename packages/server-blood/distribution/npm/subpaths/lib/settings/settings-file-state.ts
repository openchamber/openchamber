import { isDeepStrictEqual } from 'node:util';
import { binding } from '../../native.js';
import { createFolderChangeWatch } from '../fs/folder-change-watch.js';
import { parseJsonFileText } from '../shared/json-values.js';
import { isBlankSettingsText, isNotifiableSettingsKey, parsePreferencesDocument } from './settings-files.js';
import { isStoredFractionalGoalBudget } from './settings-session-limits.js';
import { withSettingsRecoveryLock } from './settings-lock.js';
import { resolvePublishWatchDirectories } from './settings-publication.js';
import type { createSettingsFileState as Create } from '../../../contracts/lib/settings/settings-file-state.js';
import type { PreferenceFields } from '../../../contracts/lib/settings/settings-files.js';
import type { SettingsDocument } from '../../../contracts/lib/settings/settings-helpers.js';
export { SettingsWriteConflict } from '../../settings-conflict.js';
export type { SettingsFileChange } from '../../../contracts/lib/settings/settings-file-state.js';

type API = ReturnType<typeof Create>;
type Result = Awaited<ReturnType<API['read']>>;
type Document = SettingsDocument | PreferenceFields;
type State = { revision: number; text?: string; failed?: boolean; accepted?: Document; reported?: Document };
const sources = ['settings', 'preferences'] as const;
type Source = typeof sources[number];
interface States { settings: State; preferences: State }
const observe = binding<(state: State, revision: number, text: string, value: Document, written: boolean) => boolean>('preferences.observed');
const pending = binding<(state: State, notify: typeof isNotifiableSettingsKey, equal: typeof isDeepStrictEqual) => string[]>('preferences.pending');
const valid = binding<(key: string, value: unknown, fractional: typeof isStoredFractionalGoalBudget,
  sanitize: Parameters<typeof Create>[0]['sanitizeSettingsUpdate']) => boolean>('preferences.validateValue');
const missing = (e: unknown) => e !== null && typeof e === 'object' && 'code' in e && e.code === 'ENOENT';

export const createSettingsFileState: typeof Create = options => {
  const { fsPromises: fs, path, settingsFilePath, preferencesFilePath, logger = console, sanitizeSettingsUpdate } = options;
  const paths = { settings: settingsFilePath, preferences: preferencesFilePath };
  const states: States = { settings: { revision: 0 }, preferences: { revision: 0 } };
  const backups: string[] = [];
  function validateValue(key: string, value: unknown) {
    if (!valid(key, value, isStoredFractionalGoalBudget, sanitizeSettingsUpdate)) throw new Error('Invalid setting value');
  }
  function parse(source: Source, text: string) {
    const raw = parseJsonFileText(text);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Invalid settings document');
    if (source === 'settings') {
      for (const [key, value] of Object.entries(raw)) if (isNotifiableSettingsKey(key)) validateValue(key, value);
      return raw;
    }
    const parsed = parsePreferencesDocument(text);
    if (!parsed.ok) throw new Error('Invalid preferences document');
    for (const [key, field] of Object.entries(parsed.fields)) {
      if (!isNotifiableSettingsKey(key)) continue;
      if ('value' in field) validateValue(key, field.value);
      for (const own of Object.values(field.surfaces ?? {})) validateValue(key, own.value);
    }
    return parsed.fields;
  }
  async function load(file: string) {
    const text = await fs.readFile(file, 'utf8');
    if (!isBlankSettingsText(text)) return text;
    return withSettingsRecoveryLock(settingsFilePath, async () => {
      const current = await fs.readFile(file, 'utf8');
      if (!isBlankSettingsText(current)) return current;
      const backup = `${file}.damaged-${new Date().toISOString().replace(/[:.]/g, '-')}`;
      try {
        await fs.rename(file, backup);
        backups.push(path.basename(backup));
        logger.warn(`${path.basename(file)} held no settings; moved it to ${path.basename(backup)} and starting it fresh.`);
      } catch (error) { if (!missing(error)) throw error; }
      throw Object.assign(new Error(`${path.basename(file)} held no settings`), { code: 'ENOENT' });
    });
  }
  function snapshot(state: State): Result {
    if (state.accepted === undefined) return { status: 'missing' };
    return { status: 'ok', document: structuredClone(state.accepted), revision: state.revision };
  }
  async function read(source: 'settings'): Promise<Result & { document?: SettingsDocument | undefined }>;
  async function read(source: 'preferences'): Promise<Result & { document?: PreferenceFields | undefined }>;
  async function read(source: Source): Promise<Result>;
  async function read(source: Source): Promise<Result> {
    const state = states[source];
    const { revision } = state;
    try {
      const text = await load(paths[source]);
      const value = (state.text === text ? state.accepted : undefined) ?? parse(source, text);
      observe(state, revision, text, value, false);
      return snapshot(state);
    } catch (error) {
      if (state.revision !== revision) return snapshot(state);
      const gone = missing(error);
      if (gone && !state.accepted) return { status: 'missing' };
      if (!state.failed) {
        state.failed = true;
        const name = path.basename(paths[source]);
        logger.warn(gone ? `${name} is missing; keeping its last valid settings until the next save restores it.`
          : `Could not read ${name}; keeping its last valid settings and pausing writes.`);
      }
      return { status: 'failed', missing: gone, document: structuredClone(state.accepted) };
    }
  }
  async function readForWrite(source: 'settings'): Promise<Result & { document?: SettingsDocument | undefined }>;
  async function readForWrite(source: 'preferences'): Promise<Result & { document?: PreferenceFields | undefined }>;
  async function readForWrite(source: Source): Promise<Result>;
  async function readForWrite(source: Source): Promise<Result> {
    const result = await read(source);
    if (result.status !== 'failed' || !result.missing || !result.document) return result;
    return { status: 'ok', missing: true, document: result.document, revision: states[source].revision };
  }
  function readAccepted(source: 'settings'): SettingsDocument | undefined;
  function readAccepted(source: 'preferences'): PreferenceFields | undefined;
  function readAccepted(source: Source) { return structuredClone(states[source].accepted); }
  function readReported(source: 'settings'): SettingsDocument | undefined;
  function readReported(source: 'preferences'): PreferenceFields | undefined;
  function readReported(source: Source) { return structuredClone(states[source].reported); }
  const getPendingChangedKeys = (source: Source) => pending(states[source], isNotifiableSettingsKey, isDeepStrictEqual);
  const root = path.dirname(settingsFilePath);
  async function watchRoots() {
    const extra = new Set<string>();
    let resolved;
    try { resolved = await fs.realpath?.(root); } catch { resolved = root; }
    for (const file of Object.values(paths)) {
      try {
        for (const dir of await resolvePublishWatchDirectories(file, fs)) if (dir !== root && dir !== resolved) extra.add(dir);
      } catch { continue; }
    }
    return [...extra];
  }
  const watch: API['watch'] = ({ onChange, pollMs = 1000, fsWatch, timers }) => {
    let stopped = false;
    let watcher: ReturnType<typeof createFolderChangeWatch> | undefined;
    let observed: Record<Source, Result> | undefined;
    const ready = (async () => {
      const additionalRoots = await watchRoots();
      if (stopped) return;
      watcher = createFolderChangeWatch({
        root, additionalRoots, resolveAdditionalRoots: watchRoots, pollMs, fsWatch, timers, logger,
        async fingerprint() {
          const [settings, preferences] = await Promise.all([read('settings'), read('preferences')]);
          const first = !observed;
          observed = { settings, preferences };
          if (first) for (const source of sources) {
            if (stopped) return '';
            const result = observed[source];
            if (result.status === 'ok') states[source].reported = result.document;
          }
          return JSON.stringify({ settings: settings.status === 'ok' ? settings.document : null,
            preferences: preferences.status === 'ok' ? preferences.document : null });
        },
        async onChange() {
          if (!observed) return;
          for (const source of sources) {
            if (stopped) return;
            const result = observed[source];
            const state = states[source];
            if (result.status !== 'ok' || state.revision !== result.revision) continue;
            const changedKeys = getPendingChangedKeys(source);
            if (changedKeys.length) await onChange({ source, changedKeys });
            if (!stopped && state.revision === result.revision) state.reported = result.document;
          }
        },
      });
      await watcher.ready;
    })();
    return { ready, async check() { await ready; await watcher?.check(); }, stop() { stopped = true; watcher?.stop(); } };
  };
  async function readAuthoritativeSettings(): Promise<SettingsDocument> {
    const result = await read('settings');
    if (result.status === 'failed') throw new Error('Cannot read settings.json');
    return result.document ?? {};
  }
  return {
    read, readForWrite, readAccepted, readReported, getPendingChangedKeys, watch, readAuthoritativeSettings,
    readAuthoritativeSkillCatalogs: async () => (await readAuthoritativeSettings()).skillCatalogs,
    getRevision: source => states[source].revision,
    isUnreadable: source => !!states[source].failed,
    validate(source, text) { parse(source, text); },
    takeSetAsideFiles: () => backups.splice(0),
    hasUnreportedChanges(source) {
      const { reported, accepted } = states[source];
      return !!reported && !!accepted && !isDeepStrictEqual(reported, accepted);
    },
    markReported(source, revision) {
      const state = states[source];
      if (state.accepted && revision === state.revision) state.reported = state.accepted;
    },
    acknowledge(file, text, { expectedRevision = null } = {}) {
      const source = sources.find(key => paths[key] === file);
      if (!source) return;
      const state = states[source];
      const expected = expectedRevision ?? state.revision;
      if (expected !== state.revision && state.text !== text) return;
      observe(state, state.revision, text, parse(source, text), true);
    },
  };
};

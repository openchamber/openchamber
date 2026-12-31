import { createRequire } from 'node:module';
import type nodeFs from 'node:fs';
import type path from 'node:path';
import { binding } from '../../native.js';
import { isRecord } from '../shared/object-guards.js';
import { parseJsonFileText } from '../shared/json-values.js';
import { attachmentSaveModeSchema, sanitizeAttachmentSaveMode, toLegacyPastedImageSetting } from './attachment-save-mode.js';
import type { PreferenceFields, PreferencesParseResult, PreferencesWriteOptions, SettingsSurface } from '../../../contracts/lib/settings/settings-files.js';
import type { SettingsDocument } from '../../../contracts/lib/settings/settings-helpers.js';

type Fields = Record<string, { scope: string }>;
type Paths = Pick<typeof path, 'join' | 'dirname'>;
const registry: { fields: Fields } = createRequire(import.meta.url)('./settings-registry.json');
const fields = Object.fromEntries(Object.entries(registry.fields).filter(([key]) => key !== 'nodeAgentSlots'));
const validate = binding<(doc: unknown) => PreferencesParseResult>('preferences.validate');
const filter = binding<(fields: Fields, doc: SettingsDocument, profile: boolean) => SettingsDocument>('preferences.filter');
const flatten = binding<(fields: Fields, values: PreferenceFields, surface: SettingsSurface | null) => SettingsDocument>('preferences.flatten');
const build = binding<(fields: Fields, previous: PreferenceFields, doc: SettingsDocument, now: number,
  surface: SettingsSurface | null, keys: Set<string> | null) => PreferenceFields>('preferences.build');
const notifiable = binding<(fields: Fields, key: string) => boolean>('preferences.notifiable');

export const SETTINGS_TEMP_FILE_GRACE_MS = 60_000;
const filenames = ['settings.json', 'preferences.json'];
const temporary = /^([1-9]\d*)-(\d+)-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function parseSettingsTempFile(name: string, basenames: readonly string[] = filenames) {
  const basename = basenames.find(base => name.startsWith(`${base}.tmp-`));
  if (basename === undefined) return null;
  const match = temporary.exec(name.slice(basename.length + 5));
  if (!match) return null;
  const pid = Number(match[1]);
  const createdAt = Number(match[2]);
  return Number.isSafeInteger(pid) && Number.isSafeInteger(createdAt) ? { basename, pid, createdAt } : null;
}

export function isAbandonedSettingsTempFile(name: string, now: number, basenames: readonly string[] = filenames) {
  const file = parseSettingsTempFile(name, basenames);
  if (!file || !(now - file.createdAt > SETTINGS_TEMP_FILE_GRACE_MS)) return false;
  try {
    process.kill(file.pid, 0);
    return false;
  } catch (error) {
    return error !== null && typeof error === 'object' && 'code' in error && error.code === 'ESRCH';
  }
}

export const isBlankSettingsText = (text: string) => !/[^\s\0]/.test(text);
export const isProfileSettingsKey = (key: string) => fields[key]?.scope === 'profile';
export const isDeviceSettingsKey = (key: string) => fields[key]?.scope === 'device';
export const isNotifiableSettingsKey = (key: string) => notifiable(fields, key);
export const normalizeSettingsSurface = binding<(value: unknown) => SettingsSurface | null>('preferences.surface');

export function settingsSurfaceOf(req: Parameters<typeof import('../../../contracts/lib/settings/settings-files.js').settingsSurfaceOf>[0]) {
  return normalizeSettingsSurface(req.query?.surface) ?? normalizeSettingsSurface(req.get?.('x-openchamber-surface'));
}

export function preferencesFilePathFor(settingsFilePath: string, paths: Paths) {
  return paths.join(paths.dirname(settingsFilePath), 'preferences.json');
}

export function parsePreferencesDocument(raw: string): PreferencesParseResult {
  let doc;
  try {
    doc = parseJsonFileText(raw);
  } catch (error) {
    return { ok: false, reason: `invalid JSON: ${error instanceof Error ? error.message : String(error)}` };
  }
  return validate(doc);
}

export const serializePreferencesDocument = (fields: PreferenceFields) => JSON.stringify({ version: 1, fields }, null, 2);
export const instancePartOf = (doc: SettingsDocument) => filter(fields, doc, false);
export const profilePartOf = (doc: SettingsDocument) => filter(fields, doc, true);
export const flattenPreferences = (values: PreferenceFields, surface: SettingsSurface | null = null) =>
  flatten(fields, values, surface);

export function buildPreferencesFields(previous: PreferenceFields, doc: SettingsDocument, now: number,
  { surface = null, changedKeys = null }: PreferencesWriteOptions = {}) {
  return build(fields, previous, doc, now, surface, changedKeys ? new Set(changedKeys) : null);
}

export function seedPreferencesFrom(doc: SettingsDocument, now: number) {
  return buildPreferencesFields({}, { ...doc, ...sanitizeAttachmentSaveMode(doc) }, now);
}

export function legacySettingsDocumentOf(doc: SettingsDocument, values: PreferenceFields) {
  const { attachmentSaveMode, ...rest } = flattenPreferences(values);
  const parsed = attachmentSaveModeSchema.safeParse(attachmentSaveMode);
  if (parsed.success) rest.savePastedImagesAsFiles = toLegacyPastedImageSetting(parsed.data);
  return { ...instancePartOf(doc), ...rest };
}

export function readMergedSettingsSync({ fs, path, settingsFilePath }: {
  fs: Pick<typeof nodeFs, 'readFileSync'>; path: Paths; settingsFilePath: string;
}) {
  let settings: SettingsDocument = {};
  try {
    const doc = parseJsonFileText(fs.readFileSync(settingsFilePath, 'utf8'));
    if (isRecord(doc)) settings = doc;
  } catch {
    settings = {};
  }
  try {
    const values = parsePreferencesDocument(fs.readFileSync(preferencesFilePathFor(settingsFilePath, path), 'utf8'));
    return { ...settings, ...values.ok && flattenPreferences(values.fields) };
  } catch {
    return { ...settings };
  }
}

import { isDeepStrictEqual } from 'node:util';
import { binding } from '../../native.js';
import { parseJsonFileText } from '../shared/json-values.js';
import { profilePartOf } from './settings-files.js';
import type { backupHiddenLegacyProfile as Backup } from '../../../contracts/lib/settings/settings-legacy-profile-backup.js';
import type { PreferenceFields } from '../../../contracts/lib/settings/settings-files.js';
import type { SettingsDocument } from '../../../contracts/lib/settings/settings-helpers.js';

const hidden = binding<(profile: SettingsDocument, prefs: PreferenceFields, next: SettingsDocument,
  equal: typeof isDeepStrictEqual) => SettingsDocument>('preferences.hidden');
const name = 'settings.legacy-profile.json';
function parse(text: string): SettingsDocument {
  try {
    const value = parseJsonFileText(text);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch { return {}; }
}
export const backupHiddenLegacyProfile: typeof Backup = async (deps, next) => {
  const { fsPromises: fs, path, settingsFilePath, settingsFileState: state, replaceFile, flushToDisk } = deps;
  const current = state.readAccepted('settings');
  const prefs = state.readAccepted('preferences');
  if (!current || !prefs) return;
  const values = hidden(profilePartOf(current), prefs, parse(next), isDeepStrictEqual);
  if (!Object.keys(values).length) return;
  const target = path.join(path.dirname(settingsFilePath), name);
  let saved: SettingsDocument = {};
  try { saved = parse(await fs.readFile(target, 'utf8')); } catch (error) {
    if (!error || typeof error !== 'object' || !('code' in error) || error.code !== 'ENOENT') throw error;
  }
  const keys = Object.keys(values).filter(key => !Object.hasOwn(saved, key));
  if (!keys.length) return;
  for (const key of keys) saved[key] = values[key];
  const temp = `${target}.tmp-${process.pid}-${Date.now()}`;
  try {
    await fs.writeFile(temp, JSON.stringify(saved, null, 2), { encoding: 'utf8', mode: 0o600 });
    await flushToDisk(temp);
    await replaceFile(temp, target);
  } finally { await fs.rm(temp, { force: true }).catch(() => undefined); }
  console.warn(`[settings] Kept profile values that preferences.json does not hold in ${name}: ${keys.join(', ')}`);
};

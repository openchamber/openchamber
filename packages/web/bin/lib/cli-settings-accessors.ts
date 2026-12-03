import type { promises as FsPromises } from 'node:fs';
import type Path from 'node:path';
import type { JsonValue } from '../../server/lib/shared/json-values.js';
import type { SettingsDocument } from '../../server/lib/settings/settings-helpers.js';
import { withSettingsFileLock } from '../../server/lib/settings/settings-lock.js';
import { publishSettingsFile } from '../../server/lib/settings/settings-publication.js';
import { createSettingsFileReplace } from '../../server/lib/settings/settings-file-replace.js';
import { isPlainObject } from '../../server/lib/shared/guards.js';
import { parseJsonFileText } from '../../server/lib/shared/json-values.js';

export interface SettingsAccessorsDependencies {
  fsPromises: Pick<typeof FsPromises, 'readFile' | 'mkdir' | 'rename' | 'copyFile' | 'rm' | 'writeFile' | 'chmod' | 'open'>;
  path: Pick<typeof Path, 'join'>;
  dataDir: string;
  settingsFileName: string;
}

function hasSettingsErrorCode(value: unknown): value is { code?: unknown } {
  return Boolean(value) && typeof value === 'object';
}

export const createSettingsAccessors = ({ fsPromises, path, dataDir, settingsFileName }: SettingsAccessorsDependencies) => {
  const settingsPath = path.join(dataDir, settingsFileName);

  const readSettingsFromDiskMigrated = async (): Promise<JsonValue> => {
    try {
      return parseJsonFileText(await fsPromises.readFile(settingsPath, 'utf8'));
    } catch {
      return {};
    }
  };

  const readSettingsStrict = async () => {
    let raw;
    try {
      raw = await fsPromises.readFile(settingsPath, 'utf8');
    } catch (error) {
      if (hasSettingsErrorCode(error) && error.code === 'ENOENT') {
        return {};
      }
      throw error;
    }
    const corruptSettingsError = (cause: unknown) =>
      new Error(`Settings file is corrupt or unreadable: ${settingsPath} (fix or remove it, then retry)`, { cause });

    let parsed: unknown;
    try {
      parsed = parseJsonFileText(raw);
    } catch (error) {
      throw corruptSettingsError(error);
    }
    if (!isPlainObject(parsed)) {
      throw corruptSettingsError(new Error('non-object payload'));
    }
    return parsed;
  };

  const { replaceFile } = createSettingsFileReplace(fsPromises);

  const updateSettings = (update: (settings: SettingsDocument) => boolean | void) => withSettingsFileLock(settingsPath, async () => {
    const settings = await readSettingsStrict();
    if (update(settings) === false) return;
    await publishSettingsFile(settingsPath, JSON.stringify(settings, null, 2), { fsPromises, replaceFile });
  });

  const removeLegacySettings = (keys: ('relaySigningKey' | 'relayEncryptionKey')[]) => updateSettings((settings) => {
    if (!keys.some((key) => Object.hasOwn(settings, key))) return false;
    for (const key of keys) delete settings[key];
  });

  return { readSettingsFromDiskMigrated, readSettingsStrict, updateSettings, removeLegacySettings };
};

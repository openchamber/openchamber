import fs from 'node:fs';
import path from 'node:path';
import { isPlainObject } from '../shared/guards.js';
import { hasSourceControlErrorCode } from '../source-control/input-guards.js';
import { withSettingsFileLock } from './settings-lock.js';
import { publishSettingsFile } from './settings-publication.js';
import type { SettingsDocument } from './settings-helpers.js';
import { parseJsonFileText } from '../shared/json-values.js';

const readSettingsFileForUpdateSync = (filePath: string): SettingsDocument => {
  let parsed: unknown;
  try {
    parsed = parseJsonFileText(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    if (hasSourceControlErrorCode(error) && error.code === 'ENOENT') return {};
    throw new Error(`Could not read ${path.basename(filePath)}; the change was not saved`, { cause: error });
  }
  if (!isPlainObject(parsed)) throw new Error(`Could not read ${path.basename(filePath)}; the change was not saved`);
  return parsed;
};

export const updateRawSettingsFile = (
  filePath: string,
  update: (settings: SettingsDocument) => boolean | void,
  publication?: Parameters<typeof publishSettingsFile>[2],
) =>
  withSettingsFileLock(filePath, async () => {
    const settings = readSettingsFileForUpdateSync(filePath);
    if (update(settings) === false) return;
    await publishSettingsFile(filePath, JSON.stringify(settings, null, 2), publication);
  });

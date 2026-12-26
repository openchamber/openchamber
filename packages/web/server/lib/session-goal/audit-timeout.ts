import fs from 'fs';
import path from 'path';

import { readMergedSettingsSync } from '../settings/settings-files.js';
import { isNumber } from '../shared/object-guards.js';
import { openChamberDataDir } from '../shared/data-dir.js';

const OPENCHAMBER_SETTINGS_FILE = path.join(openChamberDataDir(), 'settings.json');

export const readGoalSettingsFile = () => readMergedSettingsSync({ fs, path, settingsFilePath: OPENCHAMBER_SETTINGS_FILE });

export const readAuditTimeoutMs = (settings = readGoalSettingsFile()): number | undefined => {
  const { sessionGoalAuditTimeout: mode, sessionGoalAuditTimeoutSeconds: seconds = 60 } = settings;
  if (mode === 'custom' && isNumber(seconds) && Number.isInteger(seconds) && seconds >= 1 && seconds <= 3600) return seconds * 1000;
  return undefined;
};

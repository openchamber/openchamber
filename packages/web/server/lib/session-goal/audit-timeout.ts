import fs from 'fs';
import os from 'os';
import path from 'path';

import { readMergedSettingsSync } from '../settings/settings-files.js';

export type AuditTimeoutMs = number | null | undefined;

const OPENCHAMBER_SETTINGS_FILE = path.join(
  process.env.OPENCHAMBER_DATA_DIR
    ? path.resolve(process.env.OPENCHAMBER_DATA_DIR)
    : path.join(os.homedir(), '.config', 'openchamber'),
  'settings.json',
);

export const readGoalSettingsFile = () => readMergedSettingsSync({ fs, path, settingsFilePath: OPENCHAMBER_SETTINGS_FILE });

export const readAuditTimeoutMs = (): AuditTimeoutMs => {
  const { sessionGoalAuditTimeout: mode, sessionGoalAuditTimeoutSeconds: seconds } = readGoalSettingsFile();
  if (mode === 'none') return null;
  if (mode === 'custom' && Number.isInteger(seconds) && Number(seconds) >= 1 && Number(seconds) <= 3600) return Number(seconds) * 1000;
  return undefined;
};

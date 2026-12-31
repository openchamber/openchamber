import fs from 'node:fs';
import path from 'node:path';
import { binding } from '../../native.js';
import { readMergedSettingsSync } from '../settings/settings-files.js';
import { openChamberDataDir } from '../shared/data-dir.js';

const settingsFilePath = path.join(openChamberDataDir(), 'settings.json');
const timeout = binding<(settings: ReturnType<typeof readGoalSettingsFile>) => number | undefined>('core.goalTimeout');
export const readGoalSettingsFile = () => readMergedSettingsSync({ fs, path, settingsFilePath });
export const readAuditTimeoutMs = (settings = readGoalSettingsFile()) => timeout(settings);

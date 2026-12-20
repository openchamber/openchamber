import fs from 'fs';
import os from 'os';
import path from 'path';
import { readMergedSettingsSync } from '../settings/settings-files.js';
import { parseModelSelection } from '../opencode/config-v2.js';

const settingsFile = () => path.join(
  process.env.OPENCHAMBER_DATA_DIR
    ? path.resolve(process.env.OPENCHAMBER_DATA_DIR)
    : path.join(os.homedir(), '.config', 'openchamber'),
  'settings.json',
);

export interface TitleModelSettings {
  titleModelOverride?: unknown;
  titleModelVariant?: unknown;
}

export const titleModelOf = (settings: TitleModelSettings | null | undefined) =>
  parseModelSelection(settings?.titleModelOverride, settings?.titleModelVariant);

export const readTitleModel = () => titleModelOf(readMergedSettingsSync({ fs, path, settingsFilePath: settingsFile() }));

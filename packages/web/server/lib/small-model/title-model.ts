import fs from 'fs';
import path from 'path';
import { readMergedSettingsSync } from '../settings/settings-files.js';
import { parseModelSelection } from '../opencode/config-v2.js';
import { openChamberDataDir } from '../shared/data-dir.js';

const settingsFile = () => path.join(openChamberDataDir(), 'settings.json');

export interface TitleModelSettings {
  titleModelOverride?: unknown;
  titleModelVariant?: unknown;
}

export const titleModelOf = (settings: TitleModelSettings | null | undefined) =>
  parseModelSelection(settings?.titleModelOverride, settings?.titleModelVariant);

export const readTitleModel = () => titleModelOf(readMergedSettingsSync({ fs, path, settingsFilePath: settingsFile() }));

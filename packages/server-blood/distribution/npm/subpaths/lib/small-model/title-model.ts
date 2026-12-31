import fs from 'node:fs';
import path from 'node:path';
import { parseModelSelection } from '../opencode/config-v2.js';
import { readMergedSettingsSync } from '../settings/settings-files.js';
import { openChamberDataDir } from '../shared/data-dir.js';
import type { TitleModelSettings } from '../../../contracts/lib/small-model/title-model.js';

export function titleModelOf(settings: TitleModelSettings | null | undefined) {
  return parseModelSelection(settings?.titleModelOverride, settings?.titleModelVariant);
}

export function readTitleModel() {
  const settingsFilePath = path.join(openChamberDataDir(), 'settings.json');
  return titleModelOf(readMergedSettingsSync({ fs, path, settingsFilePath }));
}

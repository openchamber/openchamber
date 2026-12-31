import fs from 'node:fs';
import path from 'node:path';
import { readMergedSettingsSync } from '../settings/settings-files.js';
import { asNonEmptyString, hasProperties } from '../shared/object-guards.js';
import { openChamberDataDir } from '../shared/data-dir.js';

const settingsFilePath = path.join(openChamberDataDir(), 'settings.json');
function read(field: 'walkthroughModelOverride' | 'walkthroughModelVariant') {
  const settings = readMergedSettingsSync({ fs, path, settingsFilePath });
  return hasProperties(settings) ? asNonEmptyString(settings[field]) : null;
}
export const readWalkthroughModelOverride = () => read('walkthroughModelOverride');
export const readWalkthroughModelVariant = () => readWalkthroughModelOverride() && read('walkthroughModelVariant');

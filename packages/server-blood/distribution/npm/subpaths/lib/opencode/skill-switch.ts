import { binding } from '../../native.js';
import { getFolderConfigPaths, getJsonWriteTarget, readConfigFile, readConfigLayers, writeConfig } from './config-files.js';
import { writeSkillDisabled } from './config-v2.js';
import type * as API from '../../../contracts/lib/opencode/skill-switch.js';
export type * from '../../../contracts/lib/opencode/skill-switch.js';

const io = {
  getFolderConfigPaths, getJsonWriteTarget, readConfigLayers, writeConfig, writeSkillDisabled,
  read(path: string) {
    try { return readConfigFile(path); }
    catch (error) {
      console.warn(`[skills] could not read ${path} to switch a skill on:`, error instanceof Error ? error.message : String(error));
      return null;
    }
  },
};
const change = binding<(input: API.SkillSwitchInput, config: typeof io) => string[]>('core.skillSwitch');
export const setSkillEnabled: typeof API.setSkillEnabled = input => ({ changed: change(input, io) });

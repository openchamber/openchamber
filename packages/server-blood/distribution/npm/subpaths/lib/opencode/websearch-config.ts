import { binding } from '../../native.js';
import { AGENT_SCOPE, getFolderConfigPaths, getJsonWriteTarget, readConfigFile, readConfigLayers, writeConfig } from './config-files.js';
import { findWebSearchProjectOverride, writeCompactionSettings, writeExperimentalFlag, writeWarmingDuration, writeWarmingEnabled, writeWebSearchSelection } from './config-v2.js';
import { readVideoModel, writeVideoModel } from './video-model-config.js';
import type * as API from '../../../contracts/lib/opencode/websearch-config.js';

const user = () => getJsonWriteTarget(readConfigLayers(null), AGENT_SCOPE.USER);
const update = binding<<Args extends unknown[]>(target: ReturnType<typeof user>, edit: (config: ReturnType<typeof user>['config'], ...args: Args) => boolean, write: typeof writeConfig, ...args: Args) => ReturnType<typeof API.setWarmingEnabled>>('models.write');
export const setWebSearchSelection: typeof API.setWebSearchSelection = value => update(user(), writeWebSearchSelection, writeConfig, value);
export const getVideoModel = () => readVideoModel(user().config);
export const setVideoModel: typeof API.setVideoModel = value => ({ changed: update(user(), writeVideoModel, writeConfig, value).changed });
export const setWarmingEnabled: typeof API.setWarmingEnabled = value => update(user(), writeWarmingEnabled, writeConfig, value);
export const setWarmingDuration: typeof API.setWarmingDuration = value => update(user(), writeWarmingDuration, writeConfig, value);
export const setCompactionSettings: typeof API.setCompactionSettings = value => update(user(), writeCompactionSettings, writeConfig, value);
export const setExperimentalFlag: typeof API.setExperimentalFlag = (flag, enabled) => update(user(), writeExperimentalFlag, writeConfig, flag, enabled);
export const getWebSearchSource: typeof API.getWebSearchSource = directory => {
  const layers = readConfigLayers(directory);
  const files = getFolderConfigPaths(directory).reverse().flatMap(path => {
    try { return [{ path, config: readConfigFile(path) }]; } catch { return []; }
  });
  return { projectPath: findWebSearchProjectOverride(layers, files) };
};

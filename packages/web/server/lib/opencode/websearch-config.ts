import {
  AGENT_SCOPE,
  getFolderConfigPaths,
  getJsonWriteTarget,
  readConfigFile,
  readConfigLayers,
  writeConfig,
} from './config-files.js';
import {
  findWebSearchProjectOverride,
  writeCompactionSettings,
  writeExperimentalFlag,
  writeWarmingDuration,
  writeWarmingEnabled,
  writeWebSearchSelection,
} from './config-v2.js';
import type { CompactionUpdate, ExperimentalConfigFlag, WebSearchSelection } from './config-v2.js';
import type { OpenCodeConfigLayer } from './config-files.js';
import { readVideoModel, writeVideoModel } from './video-model-config.js';

const updateUserConfig = (edit: (config: OpenCodeConfigLayer) => boolean) => {
  const target = getJsonWriteTarget(readConfigLayers(null), AGENT_SCOPE.USER);
  const changed = edit(target.config);
  if (changed) writeConfig(target.config, target.path);
  return { path: target.path, changed };
};

export function setWebSearchSelection(selection: WebSearchSelection) {
  return updateUserConfig((config) => writeWebSearchSelection(config, selection));
}

export function getVideoModel() {
  return readVideoModel(getJsonWriteTarget(readConfigLayers(null), AGENT_SCOPE.USER).config);
}

export function setVideoModel(model: string | null) {
  const { changed } = updateUserConfig((config) => writeVideoModel(config, model));
  return { changed };
}

export function setWarmingEnabled(enabled: boolean) {
  return updateUserConfig((config) => writeWarmingEnabled(config, enabled));
}

export function setWarmingDuration(minutes: number) {
  return updateUserConfig((config) => writeWarmingDuration(config, minutes));
}

export function setCompactionSettings(update: CompactionUpdate) {
  return updateUserConfig((config) => writeCompactionSettings(config, update));
}

export function setExperimentalFlag(flag: ExperimentalConfigFlag, enabled: boolean) {
  return updateUserConfig((config) => writeExperimentalFlag(config, flag, enabled));
}

export function getWebSearchSource(directory: string | null) {
  return { projectPath: findWebSearchProjectOverride(readConfigLayers(directory), readProjectConfigFiles(directory)) };
}


function readProjectConfigFiles(directory: string | null) {
  const files: Array<{ path: string; config: OpenCodeConfigLayer }> = [];
  for (const filePath of getFolderConfigPaths(directory).reverse()) {
    try {
      files.push({ path: filePath, config: readConfigFile(filePath) });
    } catch {
      continue;
    }
  }
  return files;
}

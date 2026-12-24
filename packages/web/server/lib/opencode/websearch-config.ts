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

export function setWebSearchSelection(selection: WebSearchSelection) {
  const layers = readConfigLayers(null);
  const target = getJsonWriteTarget(layers, AGENT_SCOPE.USER);
  const changed = writeWebSearchSelection(target.config, selection);
  if (changed) writeConfig(target.config, target.path);
  return { path: target.path, changed };
}

export function getVideoModel() {
  return readVideoModel(getJsonWriteTarget(readConfigLayers(null), AGENT_SCOPE.USER).config);
}

export function setVideoModel(model: string | null) {
  const target = getJsonWriteTarget(readConfigLayers(null), AGENT_SCOPE.USER);
  const changed = writeVideoModel(target.config, model);
  if (changed) writeConfig(target.config, target.path);
  return { changed };
}

export function setWarmingEnabled(enabled: boolean) {
  const layers = readConfigLayers(null);
  const target = getJsonWriteTarget(layers, AGENT_SCOPE.USER);
  const changed = writeWarmingEnabled(target.config, enabled);
  if (changed) writeConfig(target.config, target.path);
  return { path: target.path, changed };
}

export function setWarmingDuration(minutes: number) {
  const layers = readConfigLayers(null);
  const target = getJsonWriteTarget(layers, AGENT_SCOPE.USER);
  const changed = writeWarmingDuration(target.config, minutes);
  if (changed) writeConfig(target.config, target.path);
  return { path: target.path, changed };
}

export function setCompactionSettings(update: CompactionUpdate) {
  const layers = readConfigLayers(null);
  const target = getJsonWriteTarget(layers, AGENT_SCOPE.USER);
  const changed = writeCompactionSettings(target.config, update);
  if (changed) writeConfig(target.config, target.path);
  return { path: target.path, changed };
}

export function setExperimentalFlag(flag: ExperimentalConfigFlag, enabled: boolean) {
  const layers = readConfigLayers(null);
  const target = getJsonWriteTarget(layers, AGENT_SCOPE.USER);
  const changed = writeExperimentalFlag(target.config, flag, enabled);
  if (changed) writeConfig(target.config, target.path);
  return { path: target.path, changed };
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

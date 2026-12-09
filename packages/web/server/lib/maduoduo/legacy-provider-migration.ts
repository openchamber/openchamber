import fs from 'node:fs';

import { CONFIG_FILE, readConfigFile, writeConfig } from '../opencode/config-files.js';
import { toProviderEntity, writeSectionEntry } from '../opencode/config-v2.js';
import { isRecord, isString } from '../shared/object-guards.js';
import type { OpenCodeConfigLayer } from '../opencode/config-files.js';
import type { ProviderEntity, ProviderModelEntity } from '../opencode/config-v2-contracts.js';

const OPENAI_COMPATIBLE_PACKAGE = 'aisdk:@ai-sdk/openai-compatible';

interface LegacyProviderMigrationOptions {
  configPath?: string | undefined;
  logger?: Pick<Console, 'log' | 'warn'> | undefined;
}

export interface LegacyProviderMigrationResult {
  migrated: boolean;
  providerIDs: string[];
  skippedIDs: string[];
  reason?: string;
}

const withModelIDs = (models: ProviderEntity['models']): ProviderEntity['models'] => {
  if (!models) return models;
  return Object.fromEntries(
    Object.entries(models).map(([modelID, model]) => {
      const next: ProviderModelEntity = { ...model };
      if (!isString(next.modelID) || !next.modelID.trim()) next.modelID = modelID;
      return [modelID, next];
    }),
  );
};

const convertLegacyProvider = <Raw>(raw: Raw): ProviderEntity | null => {
  const entity = toProviderEntity(raw);
  if (!isString(entity.name) || !entity.name.trim()) return null;
  if (!isRecord(entity.settings) || !isString(entity.settings.baseURL) || !entity.settings.baseURL.trim()) {
    return null;
  }
  const converted: ProviderEntity = {
    ...entity,
    package: entity.package || OPENAI_COMPATIBLE_PACKAGE,
  };
  const models = withModelIDs(entity.models);
  if (models) converted.models = models;
  return converted;
};

const removeLegacyProviderEntries = (config: OpenCodeConfigLayer) => {
  const legacy = config.provider;
  if (isRecord(legacy) && Object.keys(legacy).length === 0) delete config.provider;
};

export const migrateLegacyOpenCodeProviders = ({
  configPath = CONFIG_FILE,
  logger = console,
}: LegacyProviderMigrationOptions = {}): LegacyProviderMigrationResult => {
  if (!fs.existsSync(configPath)) {
    return { migrated: false, providerIDs: [], skippedIDs: [], reason: 'no-config' };
  }

  let config: OpenCodeConfigLayer;
  try {
    config = readConfigFile(configPath);
  } catch {
    logger.warn('[maduoduo] legacy OpenCode provider migration skipped: config cannot be parsed');
    return { migrated: false, providerIDs: [], skippedIDs: [], reason: 'invalid-config' };
  }

  const legacy = config.provider;
  if (!isRecord(legacy)) {
    return { migrated: false, providerIDs: [], skippedIDs: [], reason: 'no-legacy-providers' };
  }

  const nativeProviders = isRecord(config.providers) ? config.providers : null;
  const providerIDs: string[] = [];
  const skippedIDs: string[] = [];

  for (const [providerID, raw] of Object.entries(legacy)) {
    if (!isRecord(raw) || (nativeProviders !== null && nativeProviders[providerID] !== undefined)) {
      skippedIDs.push(providerID);
      continue;
    }
    const converted = convertLegacyProvider(raw);
    if (!converted) {
      skippedIDs.push(providerID);
      continue;
    }
    writeSectionEntry(config, 'providers', providerID, converted);
    providerIDs.push(providerID);
  }

  if (providerIDs.length === 0) {
    return { migrated: false, providerIDs, skippedIDs, reason: 'nothing-convertible' };
  }

  removeLegacyProviderEntries(config);

  try {
    writeConfig(config, configPath);
  } catch {
    logger.warn('[maduoduo] legacy OpenCode provider migration could not write the config');
    return { migrated: false, providerIDs: [], skippedIDs, reason: 'write-failed' };
  }

  logger.log(`[maduoduo] migrated legacy OpenCode providers: ${providerIDs.join(', ')}`);
  return { migrated: true, providerIDs, skippedIDs };
};

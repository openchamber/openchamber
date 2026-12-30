import { HarnessInstanceConfigSchema, type HarnessInstanceConfig } from './contracts.js';
import type { JsonValue } from '../shared/json-values.js';

export const sanitizeHarnessInstances = (values: readonly JsonValue[]): HarnessInstanceConfig[] => {
  const harnesses: HarnessInstanceConfig[] = [];
  for (const raw of values) {
    const parsed = HarnessInstanceConfigSchema.safeParse(raw);
    if (!parsed.success) continue;
    const data = parsed.data;
    const config: HarnessInstanceConfig = { id: data.id, kind: data.kind };
    if (data.label) config.label = data.label;
    if (data.description) config.description = data.description;
    if (data.command) config.command = data.command;
    if (data.env) config.env = data.env;
    if (data.options) config.options = data.options;
    if (data.models) config.models = data.models;
    if (data.additionalModels) config.additionalModels = data.additionalModels;
    if (data.disallowedTools) config.disallowedTools = data.disallowedTools;
    if (data.enabled !== undefined) config.enabled = data.enabled;
    if (data.order !== undefined) config.order = data.order;
    if (data.instanceSettings) config.instanceSettings = data.instanceSettings;
    harnesses.push(config);
  }
  return harnesses;
};

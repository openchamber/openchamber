import {
  EMPTY_HARNESS_CAPABILITIES,
  type HarnessCapabilities,
  type HarnessCommand,
  type HarnessModel,
  type HarnessThinkingOption,
} from '../../contracts.js';
import type { JsonValue } from '../../../shared/json-values.js';
import { parseJsonBoolean, parseJsonNumber, parseJsonRecord, parseJsonString } from '../../../shared/external-json.js';

export const PI_CAPABILITIES: HarnessCapabilities = {
  ...EMPTY_HARNESS_CAPABILITIES,
  supportsStreaming: true,
  supportsSessionPersistence: true,
  supportsSessionListing: true,
  supportsDynamicModes: false,
  supportsMcpServers: false,
  supportsNativeTools: false,
  supportsAppendSystemPrompt: true,
  supportsReasoningStream: true,
  supportsToolInvocations: true,
  supportsPermissions: false,
  supportsQuestions: true,
  supportsSteering: true,
  supportsCommands: true,
  supportsSkills: true,
  supportsImages: true,
  supportsRewindConversation: false,
  supportsRewindFiles: false,
  supportsRewindBoth: false,
  supportsBackgroundWork: false,
};

export const DEFAULT_THINKING_LEVELS = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];

const THINKING_LABELS = new Map<string, string>([
  ['off', 'Off'],
  ['minimal', 'Minimal'],
  ['low', 'Low'],
  ['medium', 'Medium'],
  ['high', 'High'],
  ['xhigh', 'XHigh'],
  ['max', 'Max'],
]);

export const mapThinkingOptions = (levels: readonly string[]): HarnessThinkingOption[] => levels.map((level) => ({
  id: level,
  label: THINKING_LABELS.get(level) ?? level.charAt(0).toUpperCase() + level.slice(1),
}));

export const parseModelRecord = (value: JsonValue | undefined): HarnessModel | null => {
  const record = parseJsonRecord(value);
  if (!record) return null;
  const provider = parseJsonString(record.provider);
  const id = parseJsonString(record.id);
  if (!provider || !id) return null;
  const name = parseJsonString(record.name) ?? id;
  const contextWindow = parseJsonNumber(record.contextWindow);
  const maxTokens = parseJsonNumber(record.maxTokens);
  const metadata: Record<string, JsonValue> = {};
  metadata.provider = provider;
  metadata.modelId = id;
  const reasoning = parseJsonBoolean(record.reasoning);
  if (reasoning !== null) metadata.reasoning = reasoning;
  const model: HarnessModel = {
    id: `${provider}/${id}`,
    label: name.includes('/') ? name : `${provider}/${name}`,
    metadata,
  };
  if (contextWindow !== null && contextWindow > 0) model.contextWindowMaxTokens = contextWindow;
  if (maxTokens !== null && maxTokens > 0) model.maxOutputTokens = maxTokens;
  if (Array.isArray(record.input)) {
    const modalities: string[] = [];
    for (const entry of record.input) {
      const modality = parseJsonString(entry);
      if (modality && !modalities.includes(modality)) modalities.push(modality);
    }
    if (modalities.length > 0) model.inputModalities = modalities;
  }
  return model;
};

export const modelIdFromState = (value: JsonValue | undefined): string | null => {
  const record = parseJsonRecord(value);
  if (!record) return null;
  const provider = parseJsonString(record.provider);
  const id = parseJsonString(record.id);
  return provider && id ? `${provider}/${id}` : null;
};

export const readStringList = (value: JsonValue | undefined): string[] => {
  if (!Array.isArray(value)) return [];
  const result: string[] = [];
  for (const item of value) {
    const parsed = parseJsonString(item);
    if (parsed) result.push(parsed);
  }
  return result;
};

export const mapCommands = (value: JsonValue | null): HarnessCommand[] => {
  const record = parseJsonRecord(value);
  const rawCommands = record && Array.isArray(record.commands) ? record.commands : [];
  const commands: HarnessCommand[] = [];
  for (const raw of rawCommands) {
    const entry = parseJsonRecord(raw);
    const name = parseJsonString(entry?.name);
    if (!entry || !name) continue;
    const description = parseJsonString(entry.description);
    const source = parseJsonString(entry.source);
    const command: HarnessCommand = { name, kind: source === 'skill' ? 'skill' : 'command' };
    if (description) command.description = description;
    commands.push(command);
  }
  return commands;
};

export const modelIdFromCatalog = (value: JsonValue | undefined): string | null => modelIdFromState(value);

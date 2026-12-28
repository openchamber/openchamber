import { EMPTY_HARNESS_CAPABILITIES, type HarnessCommand, type HarnessModel } from '../../contracts.js';
import type { JsonObject, JsonValue } from '../../../shared/json-values.js';
import { parseJsonBoolean, parseJsonRecord, parseJsonString } from '../../../shared/external-json.js';
import { toThinkingOptions } from '../shared/common.js';

export const CLAUDE_CAPABILITIES = {
  ...EMPTY_HARNESS_CAPABILITIES,
  supportsStreaming: true,
  supportsSessionPersistence: true,
  supportsSessionListing: false,
  supportsDynamicModes: true,
  supportsMcpServers: true,
  supportsNativeTools: true,
  supportsAppendSystemPrompt: true,
  supportsReasoningStream: true,
  supportsToolInvocations: true,
  supportsPermissions: true,
  supportsQuestions: true,
  supportsSteering: false,
  supportsCommands: true,
  supportsSkills: true,
  supportsImages: true,
  supportsRewindConversation: false,
  supportsRewindFiles: false,
  supportsRewindBoth: false,
  supportsBackgroundWork: false,
};

export const nowIso = (now: () => number): string => new Date(now()).toISOString();

export const EFFORT_LEVELS = new Set(['low', 'medium', 'high', 'xhigh', 'max']);
const CLI_MODES = new Set(['default', 'acceptEdits', 'auto', 'plan', 'bypassPermissions', 'dontAsk']);

export const toCliMode = (mode: string | null | undefined): string => {
  if (mode && CLI_MODES.has(mode)) return mode;
  return 'default';
};

export const parseClaudeCommands = (value: JsonValue | null | undefined): HarnessCommand[] => {
  const record = parseJsonRecord(value);
  const rawCommands = record && Array.isArray(record.commands) ? record.commands : [];
  const commands: HarnessCommand[] = [];
  for (const raw of rawCommands) {
    const entry = parseJsonRecord(raw);
    if (!entry) continue;
    const name = parseJsonString(entry.name);
    if (!name) continue;
    const command: HarnessCommand = { name, kind: 'command' };
    const description = parseJsonString(entry.description);
    if (description) command.description = description;
    const hint = parseJsonString(entry.argumentHint);
    if (hint) command.argumentHint = hint;
    commands.push(command);
  }
  return commands;
};

export const parseClaudeModels = (value: JsonValue | null | undefined): HarnessModel[] => {
  const record = parseJsonRecord(value);
  const rawModels = record && Array.isArray(record.models) ? record.models : [];
  const models: HarnessModel[] = [];
  const seen = new Set<string>();
  for (const raw of rawModels) {
    const entry = parseJsonRecord(raw);
    if (!entry) continue;
    const id = parseJsonString(entry.value);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const model: HarnessModel = {
      id,
      label: parseJsonString(entry.displayName) ?? id,
    };
    const description = parseJsonString(entry.description);
    if (description) model.description = description;
    const levels: string[] = [];
    if (Array.isArray(entry.supportedEffortLevels)) {
      for (const rawLevel of entry.supportedEffortLevels) {
        const level = parseJsonString(rawLevel);
        if (level && !levels.includes(level)) levels.push(level);
      }
    }
    if (parseJsonBoolean(entry.supportsThinkingOff) === true && !levels.includes('off')) levels.push('off');
    if (levels.length > 0) {
      const options = toThinkingOptions(levels);
      const defaultLevel = levels.includes('high') ? 'high' : levels.includes('medium') ? 'medium' : levels[0] ?? null;
      if (defaultLevel) {
        for (const option of options) option.isDefault = option.id === defaultLevel;
        model.defaultThinkingOptionId = defaultLevel;
      }
      model.thinkingOptions = options;
    }
    model.contextWindowMaxTokens = id.includes('[1m]') ? 1_000_000 : 200_000;
    model.maxOutputTokens = /haiku/i.test(`${id} ${description ?? ''}`) ? 64_000 : 128_000;
    model.inputModalities = ['text', 'image'];
    models.push(model);
  }
  return models;
};

export const modelContentBlocks = (entry: JsonObject): JsonObject[] => {
  const raw = entry.content;
  if (!Array.isArray(raw)) return [];
  const blocks: JsonObject[] = [];
  for (const item of raw) {
    const record = parseJsonRecord(item);
    if (record) blocks.push(record);
  }
  return blocks;
};

export const toolResultText = (content: JsonValue | undefined): string => {
  const text = parseJsonString(content);
  if (text !== null) return text;
  if (!Array.isArray(content)) return '';
  const parts: string[] = [];
  for (const raw of content) {
    const block = parseJsonRecord(raw);
    if (!block) continue;
    const part = parseJsonString(block.text) ?? parseJsonString(block.content);
    if (part) parts.push(part);
  }
  return parts.join('\n');
};

export interface StreamingBlock {
  type: string;
  itemId: string;
  text: string;
  toolId?: string;
  name?: string;
  jsonBuffer: string;
  input?: JsonValue | undefined;
}


import {
  EMPTY_HARNESS_CAPABILITIES,
  type HarnessCapabilities,
  type HarnessCommand,
  type HarnessModel,
} from '../../contracts.js';
import type { JsonValue } from '../../../shared/json-values.js';
import { parseJsonRecord, parseJsonString } from '../../../shared/external-json.js';
import { mapThinkingOptions, parseModelRecord, readStringList } from '../pi/catalog.js';

export const OMP_CAPABILITIES: HarnessCapabilities = {
  ...EMPTY_HARNESS_CAPABILITIES,
  supportsStreaming: true,
  supportsSessionPersistence: true,
  supportsSessionListing: false,
  supportsDynamicModes: false,
  supportsMcpServers: false,
  supportsNativeTools: true,
  supportsAppendSystemPrompt: false,
  supportsReasoningStream: true,
  supportsToolInvocations: true,
  supportsPermissions: true,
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

export const approvalArgsForMode = (mode: string | null | undefined): string[] => {
  switch (mode) {
    case 'write':
      return ['--approval-mode', 'write'];
    case 'ask':
      return ['--approval-mode', 'always-ask'];
    case 'full':
    default:
      return ['--approval-mode', 'yolo'];
  }
};

export const parseOmpModel = (raw: JsonValue): HarnessModel | null => {
  const record = parseJsonRecord(raw);
  if (!record) return null;
  const provider = parseJsonString(record.provider);
  const id = parseJsonString(record.id);
  if (!provider || !id) return null;
  const model = parseModelRecord(raw);
  if (!model) return null;
  const thinking = parseJsonRecord(record.thinking);
  const levels = thinking ? readStringList(thinking.efforts) : [];
  const defaultLevel = thinking ? parseJsonString(thinking.defaultLevel) ?? parseJsonString(thinking.default) : null;
  if (levels.length > 0) {
    const options = mapThinkingOptions(levels);
    if (defaultLevel) {
      for (const option of options) option.isDefault = option.id === defaultLevel;
      model.defaultThinkingOptionId = defaultLevel;
    }
    model.thinkingOptions = options;
  }
  return model;
};

export const parseOmpCommands = (value: JsonValue | null): HarnessCommand[] => {
  const record = parseJsonRecord(value);
  const rawCommands = record && Array.isArray(record.commands) ? record.commands : [];
  const commands: HarnessCommand[] = [];
  for (const raw of rawCommands) {
    const entry = parseJsonRecord(raw);
    if (!entry) continue;
    const name = parseJsonString(entry.name);
    if (!name) continue;
    const command: HarnessCommand = { name };
    const description = parseJsonString(entry.description);
    if (description) command.description = description;
    const input = parseJsonRecord(entry.input);
    const hint = input ? parseJsonString(input.hint) : null;
    if (hint) command.argumentHint = hint;
    commands.push(command);
  }
  return commands;
};

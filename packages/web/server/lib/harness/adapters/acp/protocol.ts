import type {
  HarnessCatalog,
  HarnessCommand,
  HarnessMode,
  HarnessModel,
  HarnessSessionConfig,
  HarnessThinkingOption,
} from '../../contracts.js';
import type { JsonObject, JsonValue } from '../../../shared/json-values.js';
import { parseJsonBoolean, parseJsonNumber, parseJsonRecord, parseJsonString } from '../../../shared/external-json.js';
import { toThinkingOptions } from '../shared/common.js';

export interface AcpConfigOptionChoice {
  value: string;
  name: string;
  description?: string;
}

export interface AcpConfigOption {
  id: string;
  name: string;
  category: string | null;
  type: string;
  currentValue: string | boolean | null;
  options: AcpConfigOptionChoice[];
}

export interface AcpSessionState {
  sessionId: string;
  modes: HarnessMode[];
  modesNative: boolean;
  models: HarnessModel[];
  thinkingOptions: HarnessThinkingOption[];
  configOptions: AcpConfigOption[];
  currentModeId: string | null;
  currentModelId: string | null;
  currentThinkingOptionId: string | null;
  loadSession: boolean;
}

const readChoices = (value: JsonValue | undefined): AcpConfigOptionChoice[] => {
  if (!Array.isArray(value)) return [];
  const choices: AcpConfigOptionChoice[] = [];
  for (const raw of value) {
    const record = parseJsonRecord(raw);
    if (!record) continue;
    const choiceValue = parseJsonString(record.value);
    if (!choiceValue) continue;
    const choice: AcpConfigOptionChoice = {
      value: choiceValue,
      name: parseJsonString(record.name) ?? choiceValue,
    };
    const description = parseJsonString(record.description);
    if (description) choice.description = description;
    choices.push(choice);
  }
  return choices;
};

export const parseConfigOptions = (value: JsonValue | undefined): AcpConfigOption[] => {
  if (!Array.isArray(value)) return [];
  const options: AcpConfigOption[] = [];
  for (const raw of value) {
    const record = parseJsonRecord(raw);
    if (!record) continue;
    const id = parseJsonString(record.id);
    if (!id) continue;
    const currentString = parseJsonString(record.currentValue);
    const currentBoolean = parseJsonBoolean(record.currentValue);
    const option: AcpConfigOption = {
      id,
      name: parseJsonString(record.name) ?? id,
      category: parseJsonString(record.category),
      type: parseJsonString(record.type) ?? 'select',
      currentValue: currentString ?? currentBoolean,
      options: readChoices(record.options),
    };
    options.push(option);
  }
  return options;
};

const findConfigOption = (options: readonly AcpConfigOption[], category: string, fallbackIds: readonly string[]): AcpConfigOption | null => {
  const byCategory = options.find((option) => option.category === category && option.options.length > 0);
  if (byCategory) return byCategory;
  return options.find((option) => fallbackIds.includes(option.id) && option.options.length > 0) ?? null;
};

export const findModelConfigOption = (options: readonly AcpConfigOption[]): AcpConfigOption | null => (
  findConfigOption(options, 'model', ['model'])
);

export const findModeConfigOption = (options: readonly AcpConfigOption[]): AcpConfigOption | null => (
  findConfigOption(options, 'mode', ['mode'])
);

export const findThinkingConfigOption = (options: readonly AcpConfigOption[]): AcpConfigOption | null => (
  findConfigOption(options, 'thought_level', ['thought_level', 'thinking', 'reasoning_effort', 'effort'])
);

const readThinkingLevels = (record: JsonObject): string[] | null => {
  const raw = record.thinking_levels ?? record.thinkingLevels;
  if (!Array.isArray(raw)) return null;
  const levels: string[] = [];
  for (const entry of raw) {
    const text = parseJsonString(entry);
    if (text) levels.push(text);
  }
  return levels;
};

const modeFromChoice = (choice: AcpConfigOptionChoice): HarnessMode => {
  const mode: HarnessMode = { id: choice.value, label: choice.name };
  if (choice.description) mode.description = choice.description;
  return mode;
};

const modelFromChoice = (choice: AcpConfigOptionChoice): HarnessModel => {
  const model: HarnessModel = { id: choice.value, label: choice.name };
  if (choice.description) model.description = choice.description;
  return model;
};

export const parseSessionState = (sessionId: string, response: JsonValue | null, loadSession: boolean, fallbackModes: readonly HarnessMode[] = []): AcpSessionState => {
  const record = parseJsonRecord(response) ?? {};
  const configOptions = parseConfigOptions(record.configOptions);
  const modesRecord = parseJsonRecord(record.modes);
  const modelsRecord = parseJsonRecord(record.models);

  const modes: HarnessMode[] = [];
  const rawModes = modesRecord && Array.isArray(modesRecord.availableModes) ? modesRecord.availableModes : [];
  const modesNative = rawModes.length > 0;
  for (const raw of rawModes) {
    const entry = parseJsonRecord(raw);
    if (!entry) continue;
    const id = parseJsonString(entry.id);
    if (!id) continue;
    const mode: HarnessMode = { id, label: parseJsonString(entry.name) ?? parseJsonString(entry.label) ?? id };
    const description = parseJsonString(entry.description);
    if (description) mode.description = description;
    modes.push(mode);
  }
  let currentModeId = modesRecord ? parseJsonString(modesRecord.currentModeId) : null;
  const modeOption = findModeConfigOption(configOptions);
  if (modes.length === 0 && modeOption) {
    for (const choice of modeOption.options) modes.push(modeFromChoice(choice));
    currentModeId = parseJsonString(modeOption.currentValue) ?? currentModeId;
  }
  if (modes.length === 0) modes.push(...fallbackModes);
  if (!currentModeId && modes.length > 0) currentModeId = modes[0]?.id ?? null;

  const models: HarnessModel[] = [];
  const rawModels = modelsRecord && Array.isArray(modelsRecord.availableModels) ? modelsRecord.availableModels : [];
  for (const raw of rawModels) {
    const entry = parseJsonRecord(raw);
    if (!entry) continue;
    const id = parseJsonString(entry.modelId) ?? parseJsonString(entry.id);
    if (!id) continue;
    const label = parseJsonString(entry.name) ?? parseJsonString(entry.displayName) ?? id;
    const model: HarnessModel = { id, label };
    const description = parseJsonString(entry.description);
    if (description) model.description = description;
    const thinkingLevels = readThinkingLevels(entry);
    if (thinkingLevels && thinkingLevels.length > 0) {
      model.thinkingOptions = toThinkingOptions(thinkingLevels);
      const defaultThinking = parseJsonString(entry.defaultThinkingOptionId) ?? parseJsonString(entry.defaultThinkingLevel);
      if (defaultThinking) model.defaultThinkingOptionId = defaultThinking;
    }
    models.push(model);
  }
  let currentModelId = modelsRecord ? parseJsonString(modelsRecord.currentModelId) : null;
  const modelOption = findModelConfigOption(configOptions);
  if (models.length === 0 && modelOption) {
    for (const choice of modelOption.options) models.push(modelFromChoice(choice));
    currentModelId = parseJsonString(modelOption.currentValue) ?? currentModelId;
  }
  if (!currentModelId && models.length > 0) currentModelId = models[0]?.id ?? null;
  for (const model of models) {
    if (model.id === currentModelId) model.isDefault = true;
  }

  const thinkingOption = findThinkingConfigOption(configOptions);
  let thinkingOptions = thinkingOption
    ? toThinkingOptions(thinkingOption.options.map((choice) => choice.value))
    : [];
  const currentThinkingOptionId = thinkingOption ? parseJsonString(thinkingOption.currentValue) : null;
  if (thinkingOptions.length === 0 && models.length > 0) {
    const match = models.find((model) => model.id === currentModelId);
    thinkingOptions = match?.thinkingOptions ?? [];
  }
  const defaultThinking = currentThinkingOptionId ?? thinkingOptions.find((option) => option.isDefault)?.id ?? thinkingOptions[0]?.id ?? null;
  if (defaultThinking) {
    for (const option of thinkingOptions) option.isDefault = option.id === defaultThinking;
  }

  return {
    sessionId,
    modes,
    modesNative,
    models,
    thinkingOptions,
    configOptions,
    currentModeId,
    currentModelId,
    currentThinkingOptionId: defaultThinking,
    loadSession,
  };
};

export const acpStateToCatalog = (state: AcpSessionState): HarnessCatalog => ({
  models: state.models.map((model) => ({ ...model })),
  modes: state.modes.map((mode) => ({ ...mode })),
  thinkingOptions: state.thinkingOptions.map((option) => ({ ...option })),
  controls: [],
  defaultModelId: state.currentModelId,
  defaultModeId: state.currentModeId,
  defaultThinkingOptionId: state.currentThinkingOptionId,
  defaultOptions: {},
  incomplete: false,
});

export const applyConfigOptionsToState = (state: AcpSessionState, configOptions: AcpConfigOption[]): AcpSessionState => {
  const modelOption = findModelConfigOption(configOptions);
  const modeOption = findModeConfigOption(configOptions);
  const thinkingOption = findThinkingConfigOption(configOptions);
  const next: AcpSessionState = { ...state, configOptions };
  const currentModelId = modelOption ? parseJsonString(modelOption.currentValue) : null;
  if (modelOption && currentModelId) {
    next.currentModelId = currentModelId;
    if (next.models.length === 0) next.models = modelOption.options.map(modelFromChoice);
  }
  const currentModeId = modeOption ? parseJsonString(modeOption.currentValue) : null;
  if (modeOption && currentModeId) {
    next.currentModeId = currentModeId;
    if (next.modes.length === 0) next.modes = modeOption.options.map(modeFromChoice);
  }
  if (thinkingOption) {
    if (thinkingOption.options.length > 0 && next.thinkingOptions.length === 0) {
      next.thinkingOptions = toThinkingOptions(thinkingOption.options.map((choice) => choice.value));
    }
    const currentThinking = parseJsonString(thinkingOption.currentValue);
    if (currentThinking) next.currentThinkingOptionId = currentThinking;
  }
  return next;
};

export const toAcpMcpServers = (servers: HarnessSessionConfig['mcpServers']): JsonObject[] => {
  if (!servers) return [];
  const result: JsonObject[] = [];
  for (const [name, server] of Object.entries(servers)) {
    if (server.type === 'stdio') {
      const entry: JsonObject = { name, command: server.command };
      if (server.args) entry.args = server.args;
      if (server.env) entry.env = Object.entries(server.env).map(([envName, value]) => ({ name: envName, value }));
      result.push(entry);
    } else {
      const entry: JsonObject = { name, url: server.url, type: server.type };
      if (server.headers) entry.headers = Object.entries(server.headers).map(([headerName, value]) => ({ name: headerName, value }));
      result.push(entry);
    }
  }
  return result;
};

export const parseCommandsUpdate = (value: JsonValue | undefined): HarnessCommand[] => {
  const record = parseJsonRecord(value);
  const rawCommands = record && Array.isArray(record.availableCommands) ? record.availableCommands : [];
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

export const contentText = (value: JsonValue | undefined): string => {
  const text = parseJsonString(value);
  if (text !== null) return text;
  if (Array.isArray(value)) {
    const parts: string[] = [];
    for (const entry of value) {
      const record = parseJsonRecord(entry);
      if (!record) continue;
      const partText = parseJsonString(record.text) ?? parseJsonString(record.content);
      if (partText) parts.push(partText);
    }
    return parts.join('\n');
  }
  const record = parseJsonRecord(value);
  if (!record) return '';
  return parseJsonString(record.text) ?? '';
};

export const parseToolCallStatus = (value: JsonValue | undefined): string => {
  const status = parseJsonString(value) ?? 'running';
  if (status === 'completed') return 'completed';
  if (status === 'failed' || status === 'error') return 'failed';
  if (status === 'pending') return 'pending';
  if (status === 'in_progress' || status === 'running') return 'running';
  return status;
};

export const parseToolCallContent = (value: JsonValue | undefined): string => {
  if (!Array.isArray(value)) return contentText(value);
  const parts: string[] = [];
  for (const raw of value) {
    const record = parseJsonRecord(raw);
    if (!record) continue;
    const type = parseJsonString(record.type);
    if (type === 'content') parts.push(contentText(record.content));
    else if (type === 'diff') {
      const path = parseJsonString(record.path) ?? 'file';
      const oldText = parseJsonString(record.oldText) ?? '';
      const newText = parseJsonString(record.newText) ?? '';
      parts.push(`--- ${path}\n+++ ${path}\n${oldText}\n${newText}`);
    } else if (type === 'terminal') {
      parts.push(parseJsonString(record.terminalOutput) ?? '');
    }
  }
  return parts.filter((part) => part.length > 0).join('\n');
};

export const parseUsage = (value: JsonValue | undefined): JsonObject | null => {
  const record = parseJsonRecord(value);
  if (!record) return null;
  const used = parseJsonNumber(record.used);
  const size = parseJsonNumber(record.size);
  if (used === null && size === null) return null;
  const usage: JsonObject = {};
  if (used !== null) usage.usedTokens = used;
  if (size !== null) usage.totalTokens = size;
  return usage;
};

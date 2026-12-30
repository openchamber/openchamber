import { EMPTY_HARNESS_CAPABILITIES, type HarnessModel, type HarnessTimelineItem } from '../../contracts.js';
import type { JsonObject, JsonValue } from '../../../shared/json-values.js';
import { parseJsonNumber, parseJsonRecord, parseJsonString, parseJsonText } from '../../../shared/external-json.js';
import { toThinkingOptions } from '../shared/common.js';

export const MUSE_CAPABILITIES = {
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
  supportsSteering: true,
  supportsCommands: false,
  supportsSkills: false,
  supportsImages: true,
  supportsRewindConversation: false,
  supportsRewindFiles: false,
  supportsRewindBoth: false,
  supportsBackgroundWork: false,
};

export interface MuseItem {
  itemId: string;
  revision: number;
  kind: string;
  status: string;
  text: string;
  visibleOutput: string;
  summary: string[];
  tool: string;
  args: string;
  callId?: string;
  failureReason?: string;
  displayText?: string;
}

export const nowIso = (now: () => number): string => new Date(now()).toISOString();

export const approvalArgs = ['--sandbox-network', 'proxy-only', '--disable-sandbox', '--trust-workspace'];
export const EFFORT_LEVELS = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'];

export const parseModel = (raw: JsonValue): HarnessModel | null => {
  const record = parseJsonRecord(raw);
  if (!record) return null;
  const id = parseJsonString(record.modelId);
  if (!id) return null;
  const model: HarnessModel = {
    id,
    label: parseJsonString(record.displayLabel) ?? id,
  };
  const contextLimit = parseJsonNumber(record.contextLimit);
  if (contextLimit !== null && contextLimit > 0) model.contextWindowMaxTokens = contextLimit;
  const outputLimit = parseJsonNumber(record.outputLimit);
  if (outputLimit !== null && outputLimit > 0) model.maxOutputTokens = outputLimit;
  const description = parseJsonString(record.description);
  if (description) model.description = description;
  if (record.isDefault === true) model.isDefault = true;
  const variants = Array.isArray(record.variants)
    ? record.variants.map((entry) => parseJsonString(entry)).filter((entry): entry is string => entry !== null)
    : [];
  const levels = variants.length > 0 ? variants : EFFORT_LEVELS;
  model.thinkingOptions = toThinkingOptions(levels);
  const defaultEffort = parseJsonString(record.defaultReasoningEffort);
  if (defaultEffort) {
    model.defaultThinkingOptionId = defaultEffort;
    for (const option of model.thinkingOptions) option.isDefault = option.id === defaultEffort;
  }
  const providerId = parseJsonString(record.providerId);
  if (providerId) model.metadata = { providerId };
  return model;
};

export const parseArgsInput = (value: string): JsonValue => {
  const parsed = parseJsonText(value);
  if (parsed === null) return { value };
  return parseJsonRecord(parsed) ?? parsed;
};

export const parseMuseItem = (item: JsonObject): MuseItem => {
  const summary: string[] = [];
  if (Array.isArray(item.summary)) {
    for (const entry of item.summary) {
      const text = parseJsonString(entry);
      if (text !== null) summary.push(text);
    }
  }
  const parsed: MuseItem = {
    itemId: parseJsonString(item.itemId) ?? `item:${Math.random().toString(16).slice(2)}`,
    revision: parseJsonNumber(item.revision) ?? 0,
    kind: parseJsonString(item.kind) ?? 'unknown',
    status: parseJsonString(item.status) ?? 'inProgress',
    text: parseJsonString(item.text) ?? '',
    visibleOutput: parseJsonString(item.visibleOutput) ?? '',
    summary,
    tool: parseJsonString(item.tool) ?? '',
    args: parseJsonString(item.args) ?? '{}',
  };
  const callId = parseJsonString(item.callId);
  if (callId) parsed.callId = callId;
  const failureReason = parseJsonString(item.failureReason);
  if (failureReason) parsed.failureReason = failureReason;
  const displayText = parseJsonString(item.displayText);
  if (displayText) parsed.displayText = displayText;
  return parsed;
};

export const mapMuseStatus = (status: string): string => {
  if (status === 'inProgress') return 'running';
  if (status === 'completed') return 'completed';
  if (status === 'cancelled') return 'canceled';
  return 'failed';
};

export const timelineItemFromMuse = (item: MuseItem): HarnessTimelineItem | null => {
  if (item.kind === 'userMessage' || item.kind === 'reminderChild') return null;
  if (item.kind === 'agentMessage') {
    return { id: `muse:${item.itemId}`, type: 'assistant_message', text: item.text };
  }
  if (item.kind === 'reasoning') {
    return { id: `muse:${item.itemId}`, type: 'reasoning', text: item.summary.join('\n') || item.text };
  }
  if (item.kind === 'compaction') {
    return {
      id: `muse:${item.itemId}`,
      type: 'compaction',
      status: item.status === 'inProgress' ? 'running' : 'completed',
      summary: 'Context compacted',
    };
  }
  const status = mapMuseStatus(item.status);
  const timeline: HarnessTimelineItem = {
    id: `tool:${item.itemId}`,
    type: 'tool_call',
    callId: item.callId ?? item.itemId,
    name: item.kind === 'toolCall' ? (item.tool || 'tool') : item.kind,
    status,
    input: parseArgsInput(item.args),
  };
  if (item.visibleOutput) timeline.output = item.visibleOutput;
  if (status === 'failed') timeline.error = item.failureReason ?? 'Tool failed';
  return timeline;
};


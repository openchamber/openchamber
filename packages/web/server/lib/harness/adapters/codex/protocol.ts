import { EMPTY_HARNESS_CAPABILITIES } from '../../contracts.js';
import type { JsonObject, JsonValue } from '../../../shared/json-values.js';
import { parseJsonNumber, parseJsonRecord, parseJsonString, parseJsonValue } from '../../../shared/external-json.js';

export interface CodexModePreset {
  approvalPolicy: string;
  sandbox: string;
  approvalsReviewer: string;
}

export interface CodexToolResult {
  callId: string;
  name: string;
  input: JsonValue;
  output?: JsonValue;
  error?: string;
  finalStatus: string;
}

export interface CodexQuestionOption {
  label: string;
  description?: string;
}

export interface CodexQuestionPrompt {
  id: string;
  header: string;
  question: string;
  options: CodexQuestionOption[];
}

const MODE_PRESETS = {
  auto: { approvalPolicy: 'on-request', sandbox: 'workspace-write', approvalsReviewer: 'user' },
  'auto-review': { approvalPolicy: 'on-request', sandbox: 'workspace-write', approvalsReviewer: 'auto_review' },
  'full-access': { approvalPolicy: 'never', sandbox: 'danger-full-access', approvalsReviewer: 'user' },
} satisfies Record<string, CodexModePreset>;

export const isValidCodexMode = (mode: string): boolean => mode === 'auto' || mode === 'auto-review' || mode === 'full-access';

export const modePresetFor = (mode: string | null | undefined): CodexModePreset => {
  if (mode === 'auto-review') return MODE_PRESETS['auto-review'];
  if (mode === 'full-access') return MODE_PRESETS['full-access'];
  return MODE_PRESETS.auto;
};

export const nowIso = (now: () => number): string => new Date(now()).toISOString();

export const normalizeItemType = (value: string | null): string => {
  switch (value) {
    case 'UserMessage':
      return 'userMessage';
    case 'AgentMessage':
      return 'agentMessage';
    case 'Reasoning':
      return 'reasoning';
    case 'Plan':
      return 'plan';
    case 'CommandExecution':
      return 'commandExecution';
    case 'FileChange':
      return 'fileChange';
    case 'McpToolCall':
      return 'mcpToolCall';
    case 'WebSearch':
      return 'webSearch';
    case 'ContextCompaction':
      return 'contextCompaction';
    default:
      return value ?? 'unknown';
  }
};

export const sandboxPolicyFor = (sandbox: string): JsonObject => {
  if (sandbox === 'danger-full-access') return { type: 'dangerFullAccess' };
  if (sandbox === 'read-only') return { type: 'readOnly' };
  return {
    type: 'workspaceWrite',
    networkAccess: false,
    writableRoots: [],
    excludeSlashTmp: false,
    excludeTmpdirEnvVar: false,
  };
};

export const appendText = (value: JsonValue | undefined): string => {
  const text = parseJsonString(value);
  if (text !== null) return text;
  const record = parseJsonRecord(value);
  if (!record) return '';
  const output = parseJsonString(record.output) ?? parseJsonString(record.aggregatedOutput) ?? parseJsonString(record.aggregated_output);
  if (output) return output;
  return '';
};

export const readReasoningText = (item: JsonObject): string => {
  const text = parseJsonString(item.text);
  if (text) return text;
  if (Array.isArray(item.summary)) {
    return item.summary.map((entry) => parseJsonString(entry) ?? '').filter(Boolean).join('\n');
  }
  if (Array.isArray(item.content)) {
    return item.content.map((entry) => parseJsonString(parseJsonRecord(entry)?.text) ?? '').filter(Boolean).join('\n');
  }
  return '';
};

export const toolCallFromItem = (item: JsonObject, status: string): CodexToolResult => {
  const type = normalizeItemType(parseJsonString(item.type));
  const callId = parseJsonString(item.id) ?? `${type}:${Math.random().toString(16).slice(2)}`;
  const itemStatus = parseJsonString(item.status);
  if (type === 'commandExecution') {
    const input: JsonObject = {};
    if (item.command !== undefined) input.command = item.command;
    const cwd = parseJsonString(item.cwd);
    if (cwd) input.cwd = cwd;
    const outputText = appendText(item.aggregatedOutput) || appendText(item.aggregated_output) || appendText(item.output) || appendText(item);
    const exitCode = parseJsonNumber(item.exitCode) ?? parseJsonNumber(item.exit_code);
    const failed = itemStatus === 'failed' || itemStatus === 'declined' || (exitCode !== null && exitCode !== 0);
    const result: CodexToolResult = { callId, name: 'shell', input, finalStatus: failed ? 'failed' : 'completed' };
    if (outputText) result.output = outputText;
    if (failed) result.error = parseJsonString(item.error) ?? (exitCode !== null ? `exit code ${exitCode}` : 'Command failed');
    return result;
  }
  if (type === 'fileChange') {
    const changes = parseJsonValue(item.changes) ?? parseJsonValue(item.files) ?? null;
    const failed = itemStatus === 'failed' || parseJsonString(item.error) !== null;
    const result: CodexToolResult = { callId, name: 'apply_patch', input: { changes }, finalStatus: failed ? 'failed' : 'completed' };
    if (changes !== null) result.output = changes;
    if (failed) result.error = parseJsonString(item.error) ?? 'File change failed';
    return result;
  }
  if (type === 'mcpToolCall') {
    const server = parseJsonString(item.server) ?? 'mcp';
    const tool = parseJsonString(item.tool) ?? 'tool';
    const failed = itemStatus === 'failed' || parseJsonString(item.error) !== null;
    const result: CodexToolResult = {
      callId,
      name: `${server}.${tool}`,
      input: parseJsonValue(item.arguments) ?? {},
      finalStatus: failed ? 'failed' : 'completed',
    };
    const value = parseJsonValue(item.result) ?? parseJsonValue(item.output);
    if (value !== null) result.output = value;
    if (failed) result.error = parseJsonString(item.error) ?? 'MCP tool failed';
    return result;
  }
  if (type === 'webSearch') {
    const query = parseJsonString(item.query);
    const result: CodexToolResult = {
      callId,
      name: 'web_search',
      input: query ? { query } : {},
      finalStatus: status === 'running' ? 'running' : 'completed',
    };
    if (item.results !== undefined) result.output = parseJsonValue(item.results);
    return result;
  }
  const failed = itemStatus === 'failed' || parseJsonString(item.error) !== null;
  const result: CodexToolResult = {
    callId,
    name: parseJsonString(item.tool) ?? type,
    input: parseJsonValue(item.arguments) ?? parseJsonValue(item.input) ?? {},
    finalStatus: status === 'running' && !failed ? 'running' : failed ? 'failed' : 'completed',
  };
  if (item.result !== undefined && item.result !== null) result.output = parseJsonValue(item.result);
  if (failed) result.error = parseJsonString(item.error) ?? 'Tool failed';
  return result;
};

export const CODEX_CAPABILITIES = {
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


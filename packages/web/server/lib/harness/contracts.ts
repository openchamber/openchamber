import { z } from 'zod';
import type { JsonValue } from '../shared/json-values.js';

export const HARNESS_CONTRACT_VERSION = 1 as const;

export const HARNESS_INSTANCE_ID_PATTERN = /^[a-z][a-z0-9-]{0,63}$/;

export interface HarnessCapabilities {
  supportsStreaming: boolean;
  supportsSessionPersistence: boolean;
  supportsSessionListing: boolean;
  supportsDynamicModes: boolean;
  supportsMcpServers: boolean;
  supportsNativeTools: boolean;
  supportsAppendSystemPrompt: boolean;
  supportsReasoningStream: boolean;
  supportsToolInvocations: boolean;
  supportsPermissions: boolean;
  supportsQuestions: boolean;
  supportsSteering: boolean;
  supportsCommands: boolean;
  supportsSkills: boolean;
  supportsImages: boolean;
  supportsRewindConversation: boolean;
  supportsRewindFiles: boolean;
  supportsRewindBoth: boolean;
  supportsBackgroundWork: boolean;
  [capability: string]: boolean;
}

export const EMPTY_HARNESS_CAPABILITIES: HarnessCapabilities = {
  supportsStreaming: false,
  supportsSessionPersistence: false,
  supportsSessionListing: false,
  supportsDynamicModes: false,
  supportsMcpServers: false,
  supportsNativeTools: false,
  supportsAppendSystemPrompt: false,
  supportsReasoningStream: false,
  supportsToolInvocations: false,
  supportsPermissions: false,
  supportsQuestions: false,
  supportsSteering: false,
  supportsCommands: false,
  supportsSkills: false,
  supportsImages: false,
  supportsRewindConversation: false,
  supportsRewindFiles: false,
  supportsRewindBoth: false,
  supportsBackgroundWork: false,
};

export interface HarnessMode {
  id: string;
  label: string;
  description?: string | undefined;
  icon?: string | undefined;
  colorTier?: string | undefined;
  permissionTier?: string | undefined;
  isUnattended?: boolean | undefined;
}

export interface HarnessThinkingOption {
  id: string;
  label: string;
  description?: string | undefined;
  isDefault?: boolean | undefined;
}

export interface HarnessModel {
  id: string;
  label: string;
  description?: string | undefined;
  aliases?: string[] | undefined;
  isSelectable?: boolean | undefined;
  isDefault?: boolean | undefined;
  contextWindowMaxTokens?: number | undefined;
  maxOutputTokens?: number | undefined;
  inputModalities?: string[] | undefined;
  thinkingOptions?: HarnessThinkingOption[] | undefined;
  defaultThinkingOptionId?: string | undefined;
  metadata?: Record<string, JsonValue> | undefined;
}

export interface HarnessOptionChoice {
  value: string;
  label: string;
  description?: string | undefined;
}

export interface HarnessOptionControl {
  type: string;
  key: string;
  label: string;
  description?: string | undefined;
  icon?: string | undefined;
  defaultValue?: string | boolean | undefined;
  choices?: HarnessOptionChoice[] | undefined;
}

export interface HarnessCatalog {
  models: HarnessModel[];
  modes: HarnessMode[];
  thinkingOptions: HarnessThinkingOption[];
  controls: HarnessOptionControl[];
  defaultModelId?: string | null | undefined;
  defaultModeId?: string | null | undefined;
  defaultThinkingOptionId?: string | null | undefined;
  defaultOptions?: Record<string, JsonValue> | undefined;
  incomplete?: boolean | undefined;
}

export interface HarnessInstallation {
  installed?: boolean | undefined;
  version?: string | undefined;
  installUrl?: string | undefined;
  updateUrl?: string | undefined;
}

export interface HarnessErrorPayload {
  code: string;
  message: string;
  details?: Record<string, JsonValue> | undefined;
  diagnostic?: string | undefined;
}

export class HarnessError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: Record<string, JsonValue> | undefined;
  readonly diagnostic: string | undefined;

  constructor(status: number, code: string, message: string, options: { details?: Record<string, JsonValue> | undefined; diagnostic?: string | undefined; cause?: unknown } = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'HarnessError';
    this.status = status;
    this.code = code;
    this.details = options.details;
    this.diagnostic = options.diagnostic;
  }

  toPayload(): HarnessErrorPayload {
    const payload: HarnessErrorPayload = { code: this.code, message: this.message };
    if (this.details !== undefined) payload.details = this.details;
    if (this.diagnostic !== undefined) payload.diagnostic = this.diagnostic;
    return payload;
  }
}

export function isHarnessError(value: unknown): value is HarnessError {
  return value instanceof HarnessError;
}

export interface HarnessInstanceSettingField {
  key: string;
  label: string;
  description?: string | undefined;
  type: string;
  required?: boolean | undefined;
  options?: Array<{ value: string; label: string }> | undefined;
  defaultValue?: string | boolean | undefined;
}

export interface HarnessInstanceSettingsSnapshot {
  fields: HarnessInstanceSettingField[];
  values: Record<string, JsonValue>;
  secretPresent: Record<string, boolean>;
}

export interface HarnessSnapshot {
  id: string;
  kind: string;
  label: string;
  description?: string | undefined;
  source: string;
  status: string;
  enabled: boolean;
  command?: string[] | undefined;
  capabilities: HarnessCapabilities;
  catalog?: HarnessCatalog | undefined;
  docsUrl?: string | undefined;
  installation?: HarnessInstallation | undefined;
  diagnosticAvailable: boolean;
  instanceSettings?: HarnessInstanceSettingsSnapshot | undefined;
  order?: number | undefined;
  error?: HarnessErrorPayload | undefined;
}

export interface HarnessListResponse {
  contractVersion: typeof HARNESS_CONTRACT_VERSION;
  harnesses: HarnessSnapshot[];
}

export interface HarnessDiagnosticRow {
  label: string;
  value: string;
}

export interface HarnessDiagnostic {
  harnessId: string;
  resolvedCommand?: string | undefined;
  resolvedPath?: string | undefined;
  version?: string | undefined;
  exitCode?: number | null | undefined;
  exitSignal?: string | null | undefined;
  stderrTail?: string | undefined;
  rows: HarnessDiagnosticRow[];
  diagnostic: string;
}

export type McpServerConfig =
  | { type: 'stdio'; command: string; args?: string[] | undefined; env?: Record<string, string> | undefined }
  | { type: 'http' | 'sse'; url: string; headers?: Record<string, string> | undefined };

export interface HarnessSessionConfig {
  directory: string;
  model?: string | null | undefined;
  mode?: string | null | undefined;
  thinkingOption?: string | null | undefined;
  permissionMode?: string | null | undefined;
  options?: Record<string, JsonValue> | undefined;
  systemPrompt?: string | undefined;
  appendSystemPrompt?: string[] | undefined;
  skills?: string[] | undefined;
  mcpServers?: Record<string, McpServerConfig> | undefined;
}

export interface HarnessAttachment {
  id: string;
  type: string;
  name?: string | undefined;
  mimeType?: string | undefined;
  size?: number | undefined;
  path?: string | undefined;
  metadata?: Record<string, JsonValue> | undefined;
}

export interface HarnessTimelineItem {
  id: string;
  type: string;
  timestamp?: string | undefined;
  text?: string | undefined;
  clientMessageId?: string | undefined;
  attachments?: HarnessAttachment[] | undefined;
  steer?: boolean | undefined;
  callId?: string | undefined;
  name?: string | undefined;
  status?: string | undefined;
  input?: JsonValue | undefined;
  output?: JsonValue | undefined;
  error?: string | undefined;
  mcp?: { server: string; tool: string } | undefined;
  items?: JsonValue[] | undefined;
  message?: string | undefined;
  code?: string | undefined;
  tone?: string | undefined;
  summary?: string | undefined;
  rawType?: string | undefined;
  data?: JsonValue | undefined;
}

export interface HarnessTimelineEntry {
  seq: number;
  turnId?: string | undefined;
  timestamp: string;
  item: HarnessTimelineItem;
}

export interface HarnessRequestChoice {
  id: string;
  label?: string | undefined;
  description?: string | undefined;
}

export interface HarnessRequest {
  id: string;
  kind: string;
  createdAt: string;
  turnId?: string | undefined;
  title?: string | undefined;
  message?: string | undefined;
  tool?: { name?: string | undefined; input?: Record<string, JsonValue> | undefined } | undefined;
  choices?: HarnessRequestChoice[] | undefined;
}

export interface HarnessRequestResponse {
  kind: string;
  behavior?: string | undefined;
  message?: string | undefined;
  answers?: string[] | undefined;
}

export interface HarnessCommand {
  name: string;
  description?: string | undefined;
  argumentHint?: string | undefined;
  kind?: string | undefined;
}

export interface HarnessSession {
  id: string;
  harnessId: string;
  directory: string;
  title?: string | null | undefined;
  status: string;
  createdAt: string;
  updatedAt: string;
  config: HarnessSessionConfig;
  capabilities: HarnessCapabilities;
  pendingRequests: HarnessRequest[];
  commands?: HarnessCommand[] | undefined;
  lastError?: HarnessErrorPayload | undefined;
}

export interface HarnessPromptContent {
  type: string;
  text?: string | undefined;
  data?: string | undefined;
  mimeType?: string | undefined;
  name?: string | undefined;
  path?: string | undefined;
}

export interface HarnessPromptReceipt {
  accepted: true;
  turnId: string;
  clientMessageId?: string | undefined;
}

export interface HarnessInterruptResult {
  settled: true;
}

export type HarnessSteerResult =
  | { accepted: true }
  | { accepted: false; reason?: string };

export interface HarnessPersistenceHandle {
  harnessId: string;
  nativeSessionId: string;
  metadata?: Record<string, JsonValue> | undefined;
}

export interface HarnessRuntimeConfigState {
  model?: string | null | undefined;
  mode?: string | null | undefined;
  thinkingOption?: string | null | undefined;
  permissionMode?: string | null | undefined;
  options: Record<string, JsonValue>;
}

export interface HarnessRuntimeConfigChanges {
  model?: string | null | undefined;
  mode?: string | null | undefined;
  thinkingOption?: string | null | undefined;
  permissionMode?: string | null | undefined;
  options?: Record<string, JsonValue> | undefined;
  title?: string | undefined;
}

export interface HarnessAdapterPromptInput {
  turnId: string;
  clientMessageId?: string | undefined;
  content: HarnessPromptContent[];
}

export interface HarnessAdapterSteerInput {
  turnId: string;
  clientMessageId?: string | undefined;
  content: HarnessPromptContent[];
}

export type HarnessAdapterEvent =
  | { type: 'turn.started'; turnId: string }
  | { type: 'timeline.item'; turnId?: string | undefined; timestamp?: string | undefined; item: HarnessTimelineItem }
  | { type: 'turn.completed'; turnId: string; usage?: JsonValue; metrics?: JsonValue }
  | { type: 'turn.failed'; turnId: string; error: HarnessErrorPayload }
  | { type: 'turn.canceled'; turnId: string; reason?: string | undefined }
  | { type: 'request.created'; request: HarnessRequest }
  | { type: 'request.resolved'; requestId: string; resolution: HarnessRequestResponse }
  | { type: 'config.changed'; config: HarnessRuntimeConfigState }
  | { type: 'commands.changed'; commands: HarnessCommand[] }
  | { type: 'notice'; message: string; tone?: 'info' | 'warning' | 'error' | undefined }
  | { type: 'process.exit'; error: HarnessErrorPayload };

export interface HarnessRuntimeSession {
  readonly persistence: HarnessPersistenceHandle;
  readonly capabilities: HarnessCapabilities;
  readonly config: HarnessRuntimeConfigState;
  readonly commands?: HarnessCommand[] | undefined;
  subscribe(listener: (event: HarnessAdapterEvent) => void): () => void;
  send(input: HarnessAdapterPromptInput): Promise<void>;
  steer?(input: HarnessAdapterSteerInput): Promise<HarnessSteerResult>;
  interrupt(): Promise<void>;
  configure?(changes: HarnessRuntimeConfigChanges): Promise<HarnessRuntimeConfigState>;
  respondToRequest?(requestId: string, response: HarnessRequestResponse): Promise<void>;
  rewind?(input: { targetItemId: string; scope: 'conversation' | 'files' | 'both' }): Promise<{ retiredFromSeq?: number | undefined }>;
  close(): Promise<void>;
}

export interface HarnessCatalogRequest {
  directory?: string | undefined;
  timeoutMs?: number | undefined;
}

export interface HarnessDiagnosticContext {
  harnessId: string;
  directory?: string | undefined;
}

export interface HarnessSnapshotContext {
  directory?: string | undefined;
}

export interface HarnessImportableSessionsInput {
  harnessId: string;
  directory?: string | undefined;
  query?: string | undefined;
  limit: number;
}

export interface HarnessImportSessionInput {
  sessionId: string;
  directory: string;
  nativeSessionId: string;
  config: HarnessSessionConfig;
}

export interface HarnessImportedSession {
  runtime: HarnessRuntimeSession;
  timeline: Array<{ turnId?: string | undefined; timestamp: string; item: HarnessTimelineItem }>;
  config: HarnessSessionConfig;
  capabilities: HarnessCapabilities;
}

export interface HarnessCreateSessionInput {
  sessionId: string;
  config: HarnessSessionConfig;
  capabilities: HarnessCapabilities;
}

export interface HarnessResumeSessionInput {
  sessionId: string;
  config: HarnessSessionConfig;
  persistence: HarnessPersistenceHandle;
  capabilities: HarnessCapabilities;
}

export interface HarnessAdapter {
  readonly kind: string;
  readonly capabilities: HarnessCapabilities;
  readonly docsUrl?: string | undefined;
  readonly instanceSettings?: HarnessInstanceSettingField[] | undefined;
  fetchCatalog(input: HarnessCatalogRequest): Promise<HarnessCatalog>;
  createSession(input: HarnessCreateSessionInput): Promise<HarnessRuntimeSession>;
  resumeSession(input: HarnessResumeSessionInput): Promise<HarnessRuntimeSession>;
  listImportableSessions?(input: HarnessImportableSessionsInput): Promise<HarnessImportableSession[]>;
  importSession?(input: HarnessImportSessionInput): Promise<HarnessImportedSession>;
  getDiagnostic?(context: HarnessDiagnosticContext): Promise<HarnessDiagnostic>;
  dispose?(): Promise<void>;
}

export interface HarnessImportableSession {
  harnessId: string;
  nativeSessionId: string;
  directory: string;
  title: string | null;
  firstPromptPreview: string | null;
  lastPromptPreview: string | null;
  lastActivityAt: string;
}

export interface HarnessInstanceConfig {
  id: string;
  kind: string;
  label?: string | undefined;
  description?: string | undefined;
  command?: string[] | undefined;
  env?: Record<string, string> | undefined;
  options?: Record<string, JsonValue> | undefined;
  models?: HarnessModel[] | undefined;
  additionalModels?: HarnessModel[] | undefined;
  disallowedTools?: string[] | undefined;
  enabled?: boolean | undefined;
  order?: number | undefined;
  instanceSettings?: Record<string, JsonValue> | undefined;
}

export interface HarnessSettingsSource {
  agentHarnesses?: readonly HarnessInstanceConfig[] | undefined;
}

const harnessThinkingOptionSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  description: z.string().optional(),
  isDefault: z.boolean().optional(),
}).passthrough();

const harnessModelSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  description: z.string().optional(),
  aliases: z.array(z.string()).optional(),
  isSelectable: z.boolean().optional(),
  isDefault: z.boolean().optional(),
  contextWindowMaxTokens: z.number().optional(),
  maxOutputTokens: z.number().optional(),
  inputModalities: z.array(z.string()).optional(),
  thinkingOptions: z.array(harnessThinkingOptionSchema).optional(),
  defaultThinkingOptionId: z.string().optional(),
  metadata: z.record(z.string(), z.json()).optional(),
}).passthrough();

export const HarnessInstanceConfigSchema = z.object({
  id: z.string().regex(HARNESS_INSTANCE_ID_PATTERN),
  kind: z.string().min(1),
  label: z.string().min(1).optional(),
  description: z.string().optional(),
  command: z.array(z.string()).optional(),
  env: z.record(z.string(), z.string()).optional(),
  options: z.record(z.string(), z.json()).optional(),
  models: z.array(harnessModelSchema).optional(),
  additionalModels: z.array(harnessModelSchema).optional(),
  disallowedTools: z.array(z.string()).optional(),
  enabled: z.boolean().optional(),
  order: z.number().optional(),
  instanceSettings: z.record(z.string(), z.json()).optional(),
}).passthrough();

export const McpServerConfigSchema: z.ZodType<McpServerConfig> = z.union([
  z.object({ type: z.literal('stdio'), command: z.string(), args: z.array(z.string()).optional(), env: z.record(z.string(), z.string()).optional() }).passthrough(),
  z.object({ type: z.union([z.literal('http'), z.literal('sse')]), url: z.string(), headers: z.record(z.string(), z.string()).optional() }).passthrough(),
]);

export const CreateHarnessSessionRequestSchema = z.object({
  id: z.string().regex(/^hses_[a-z0-9]+$/).optional(),
  harnessId: z.string().min(1),
  directory: z.string().min(1),
  title: z.string().optional(),
  model: z.string().optional(),
  mode: z.string().optional(),
  thinkingOption: z.string().optional(),
  permissionMode: z.string().optional(),
  options: z.record(z.string(), z.json()).optional(),
  systemPrompt: z.string().optional(),
  appendSystemPrompt: z.array(z.string()).optional(),
  skills: z.array(z.string()).optional(),
  mcpServers: z.record(z.string(), McpServerConfigSchema).optional(),
}).passthrough();

export const HarnessPromptRequestSchema = z.object({
  clientMessageId: z.string().min(1).optional(),
  delivery: z.enum(['auto', 'steer']).default('auto'),
  content: z.array(z.object({
    type: z.string().min(1),
    text: z.string().optional(),
    data: z.string().optional(),
    mimeType: z.string().optional(),
    name: z.string().optional(),
    path: z.string().optional(),
  }).passthrough()).min(1),
}).passthrough();

export const ConfigureHarnessSessionRequestSchema = z.object({
  title: z.string().optional(),
  model: z.string().nullable().optional(),
  mode: z.string().nullable().optional(),
  thinkingOption: z.string().nullable().optional(),
  permissionMode: z.string().nullable().optional(),
  options: z.record(z.string(), z.json()).optional(),
}).passthrough();

export const HarnessRequestResponseSchema = z.object({
  kind: z.string().min(1),
  behavior: z.string().optional(),
  message: z.string().optional(),
  answers: z.array(z.string()).optional(),
}).passthrough();

export const HarnessRewindRequestSchema = z.object({
  targetItemId: z.string().min(1),
  scope: z.enum(['conversation', 'files', 'both']),
}).passthrough();

export const HarnessArchiveRequestSchema = z.object({
  archived: z.boolean(),
}).passthrough();

export const HarnessImportSessionRequestSchema = z.object({
  harnessId: z.string().min(1),
  directory: z.string().min(1),
  nativeSessionId: z.string().min(1),
}).passthrough();

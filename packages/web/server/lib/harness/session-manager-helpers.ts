import {
  HarnessError,
  type HarnessAdapter,
  type HarnessCatalog,
  type HarnessRequest,
  type HarnessRequestResponse,
  type HarnessRuntimeSession,
  type HarnessSession,
  type HarnessSessionConfig,
  type HarnessTimelineEntry,
  type HarnessTimelineItem,
} from './contracts.js';
import type { HarnessRegistry } from './registry.js';
import type { HarnessStore } from './store.js';
import type { JsonObject, JsonValue } from '../shared/json-values.js';
import { parseJsonValueTree } from '../shared/external-json.js';
import { isRecord } from '../shared/guards.js';

export interface HarnessPublishEvent {
  type: string;
  properties: JsonObject;
}

export interface HarnessSessionManagerOptions {
  registry: HarnessRegistry;
  store: HarnessStore;
  publish?: (event: HarnessPublishEvent) => void;
  now?: () => number;
  defaultPermissionMode?: string;
}

export interface HarnessRewindResponse {
  session: HarnessSession;
  retiredFromSeq?: number | undefined;
}

export interface PromptItem {
  text: string;
  attachments: NonNullable<HarnessTimelineItem['attachments']>;
}

export interface ActiveTurn {
  turnId: string;
  cancelUnresolved: boolean;
}

export interface RuntimeEntry {
  sessionId: string;
  harnessId: string;
  adapter: HarnessAdapter;
  runtime: HarnessRuntimeSession;
  unsubscribe: () => void;
  activeTurn: ActiveTurn | null;
  pendingRequests: Map<string, HarnessRequest>;
  requestHistory: JsonObject[];
  terminalTurnIds: Set<string>;
  commands?: HarnessSession['commands'];
}

export type HarnessSessionEvent =
  | { type: 'session.updated'; session: HarnessSession }
  | { type: 'session.removed'; sessionId: string }
  | { type: 'timeline.item'; entry: HarnessTimelineEntry }
  | { type: 'timeline.rewound'; retiredFromSeq: number }
  | { type: 'turn.started'; turnId: string; timestamp: string }
  | { type: 'turn.completed'; turnId: string; usage?: JsonValue | undefined; metrics?: JsonValue | undefined }
  | { type: 'turn.failed'; turnId: string; error: HarnessRequestErrorPayload }
  | { type: 'turn.canceled'; turnId: string; reason?: string | undefined }
  | { type: 'request.created'; request: HarnessRequest }
  | { type: 'request.resolved'; requestId: string; resolution: HarnessRequestResponse }
  | { type: 'notice'; message: string; tone?: string | undefined };

type HarnessRequestErrorPayload = NonNullable<HarnessSession['lastError']>;

export const SESSION_ARCHIVED_STATUS = 'archived';
export const KNOWN_OPTION_KEYS = new Set(['sessionDir', 'rpcTimeoutMs']);

export const nowIso = (now: () => number): string => new Date(now()).toISOString();

export const toJsonValue = (value: JsonValue | HarnessRequestResponse): JsonValue => {
  const parsed = parseJsonValueTree(value);
  return parsed ? parsed.value : {};
};

export const errorPayload = (cause: unknown, code = 'HARNESS_OPERATION_FAILED'): HarnessRequestErrorPayload => {
  if (cause instanceof HarnessError) return cause.toPayload();
  const message = cause instanceof Error ? cause.message : String(cause);
  return { code, message };
};

export const asSessionStoreError = (cause: unknown, action: string): HarnessError => {
  if (cause instanceof HarnessError) return cause;
  const message = cause instanceof Error ? cause.message : String(cause);
  return new HarnessError(500, 'SESSION_STORE_FAILED', `Could not ${action}: ${message}`, { cause });
};

export const defaultCapabilities = (adapter: HarnessAdapter): HarnessAdapter['capabilities'] => ({ ...adapter.capabilities });

export const effectiveConfig = (config: HarnessSessionConfig, catalog: HarnessCatalog, input: {
  model?: string | undefined;
  mode?: string | undefined;
  thinkingOption?: string | undefined;
  permissionMode?: string | undefined;
  options?: Record<string, JsonValue> | undefined;
  defaultPermissionMode: string;
}): HarnessSessionConfig => {
  const selectedModel = input.model ?? (catalog.defaultModelId ?? catalog.models.find((model) => model.isDefault)?.id ?? catalog.models[0]?.id ?? null);
  if (input.model !== undefined) {
    if (!catalog.models.some((model) => model.id === input.model)) {
      throw new HarnessError(422, 'HARNESS_CONFIGURATION_INVALID', `Unknown model for harness: ${input.model}`);
    }
  }
  if (selectedModel && catalog.models.length > 0 && !catalog.models.some((model) => model.id === selectedModel)) {
    throw new HarnessError(422, 'HARNESS_CONFIGURATION_INVALID', `Unknown model for harness: ${selectedModel}`);
  }
  const requestedMode = input.mode;
  if (requestedMode !== undefined) {
    if (catalog.modes.length === 0) throw new HarnessError(409, 'HARNESS_CAPABILITY_UNSUPPORTED', 'This harness does not support modes');
    if (!catalog.modes.some((mode) => mode.id === requestedMode)) throw new HarnessError(422, 'HARNESS_CONFIGURATION_INVALID', `Unknown mode: ${requestedMode}`);
  }
  const selectedMode = requestedMode ?? (catalog.defaultModeId ?? null);
  const selectedThinking = input.thinkingOption ?? (catalog.defaultThinkingOptionId ?? catalog.thinkingOptions.find((option) => option.isDefault)?.id ?? catalog.thinkingOptions[0]?.id ?? null);
  if (input.thinkingOption !== undefined && catalog.thinkingOptions.length > 0 && !catalog.thinkingOptions.some((option) => option.id === input.thinkingOption)) {
    throw new HarnessError(422, 'HARNESS_CONFIGURATION_INVALID', `Unknown thinking option: ${input.thinkingOption}`);
  }
  const options = { ...(catalog.defaultOptions ?? {}), ...(input.options ?? {}) };
  for (const key of Object.keys(options)) {
    if (!KNOWN_OPTION_KEYS.has(key)) throw new HarnessError(422, 'HARNESS_CONFIGURATION_INVALID', `Unknown harness option: ${key}`);
  }
  return {
    directory: config.directory,
    model: selectedModel ?? null,
    mode: selectedMode,
    thinkingOption: selectedThinking,
    permissionMode: input.permissionMode ?? config.permissionMode ?? input.defaultPermissionMode,
    options,
    systemPrompt: config.systemPrompt,
    appendSystemPrompt: config.appendSystemPrompt,
    skills: config.skills,
    mcpServers: config.mcpServers,
  };
};

export const buildSessionConfig = (input: HarnessSessionConfig, resolved: HarnessSessionConfig): HarnessSessionConfig => ({
  ...input,
  directory: resolved.directory,
  model: resolved.model ?? null,
  mode: resolved.mode ?? null,
  thinkingOption: resolved.thinkingOption ?? null,
  permissionMode: resolved.permissionMode ?? null,
  options: resolved.options ?? {},
});

export const resolvePermissionPolicy = (session: HarnessSession, request: HarnessRequest, defaultPermissionMode: string): HarnessRequestResponse | null => {
  if (request.kind !== 'permission') return null;
  const mode = session.config.permissionMode ?? defaultPermissionMode;
  if (mode === 'readOnly') {
    return { kind: 'permission', behavior: 'deny', message: 'This session is read-only and cannot run this tool.' };
  }
  if (mode === 'auto') {
    return { kind: 'permission', behavior: 'allow' };
  }
  return null;
};

export const isJsonRecord = (value: JsonValue | undefined): value is JsonObject => isRecord(value);

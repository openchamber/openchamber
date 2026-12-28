export type HarnessJsonValue = null | boolean | number | string | HarnessJsonValue[] | { [key: string]: HarnessJsonValue | undefined };

export const HARNESS_CONTRACT_VERSION = 1 as const;

export const HARNESS_INSTANCE_ID_PATTERN = /^[a-z][a-z0-9-]{0,63}$/;

export type HarnessCapabilities = {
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
};

type HarnessMode = {
  id: string;
  label: string;
  description?: string;
  icon?: string;
  colorTier?: string;
  permissionTier?: string;
  isUnattended?: boolean;
};

type HarnessThinkingOption = {
  id: string;
  label: string;
  description?: string;
  isDefault?: boolean;
};

export type HarnessModel = {
  id: string;
  label: string;
  description?: string;
  aliases?: string[];
  isSelectable?: boolean;
  isDefault?: boolean;
  contextWindowMaxTokens?: number;
  maxOutputTokens?: number;
  inputModalities?: string[];
  thinkingOptions?: HarnessThinkingOption[];
  defaultThinkingOptionId?: string;
  metadata?: Record<string, HarnessJsonValue>;
};

type HarnessOptionChoice = {
  value: string;
  label: string;
  description?: string;
};

type HarnessOptionControl = {
  type: string;
  key: string;
  label: string;
  description?: string;
  icon?: string;
  defaultValue?: string | boolean;
  choices?: HarnessOptionChoice[];
};

export type HarnessCatalog = {
  models: HarnessModel[];
  modes: HarnessMode[];
  thinkingOptions: HarnessThinkingOption[];
  controls: HarnessOptionControl[];
  defaultModelId?: string | null;
  defaultModeId?: string | null;
  defaultThinkingOptionId?: string | null;
  defaultOptions?: Record<string, HarnessJsonValue>;
  incomplete?: boolean;
};

export type HarnessErrorPayload = {
  code: string;
  message: string;
  details?: Record<string, HarnessJsonValue>;
  diagnostic?: string;
};

export type HarnessInstallation = {
  installed?: boolean;
  version?: string;
  installUrl?: string;
  updateUrl?: string;
};

type HarnessInstanceSettingField = {
  key: string;
  label: string;
  description?: string;
  type: string;
  required?: boolean;
  options?: Array<{ value: string; label: string }>;
  defaultValue?: string | boolean;
};

export type HarnessInstanceSettingsSnapshot = {
  fields: HarnessInstanceSettingField[];
  values: Record<string, HarnessJsonValue>;
  secretPresent: Record<string, boolean>;
};

export type HarnessSnapshot = {
  id: string;
  kind: string;
  label: string;
  description?: string;
  source: string;
  status: string;
  enabled: boolean;
  command?: string[];
  capabilities: HarnessCapabilities;
  catalog?: HarnessCatalog;
  docsUrl?: string;
  installation?: HarnessInstallation;
  diagnosticAvailable: boolean;
  instanceSettings?: HarnessInstanceSettingsSnapshot;
  order?: number;
  error?: HarnessErrorPayload;
};

export type HarnessListResponse = {
  contractVersion: number;
  harnesses: HarnessSnapshot[];
};

export type HarnessDiagnosticRow = {
  label: string;
  value: string;
};

export type HarnessDiagnostic = {
  harnessId: string;
  resolvedCommand?: string;
  resolvedPath?: string;
  version?: string;
  exitCode?: number | null;
  exitSignal?: string | null;
  stderrTail?: string;
  rows: HarnessDiagnosticRow[];
  diagnostic: string;
};

export type HarnessSessionConfig = {
  directory: string;
  model?: string | null;
  mode?: string | null;
  thinkingOption?: string | null;
  permissionMode?: string | null;
  options?: Record<string, HarnessJsonValue>;
  systemPrompt?: string;
  appendSystemPrompt?: string[];
  skills?: string[];
  mcpServers?: Record<string, HarnessJsonValue>;
};

export type HarnessTimelineItem = {
  id: string;
  type: string;
  timestamp?: string;
  text?: string;
  clientMessageId?: string;
  attachments?: Array<{ id: string; type: string; name?: string; mimeType?: string; size?: number; path?: string }>;
  steer?: boolean;
  callId?: string;
  name?: string;
  status?: string;
  input?: HarnessJsonValue;
  output?: HarnessJsonValue;
  error?: string;
  message?: string;
  code?: string;
  tone?: string;
  summary?: string;
  rawType?: string;
  data?: HarnessJsonValue;
};

export type HarnessTimelineEntry = {
  seq: number;
  turnId?: string;
  timestamp: string;
  item: HarnessTimelineItem;
};

type HarnessRequestChoice = {
  id: string;
  label?: string;
  description?: string;
};

export type HarnessRequest = {
  id: string;
  kind: string;
  createdAt: string;
  turnId?: string;
  title?: string;
  message?: string;
  tool?: { name?: string; input?: Record<string, HarnessJsonValue> };
  choices?: HarnessRequestChoice[];
};

export type HarnessRequestResponse = {
  kind: string;
  behavior?: string;
  message?: string;
  answers?: string[];
};

export type HarnessSession = {
  id: string;
  harnessId: string;
  directory: string;
  title?: string | null;
  status: string;
  createdAt: string;
  updatedAt: string;
  config: HarnessSessionConfig;
  capabilities: HarnessCapabilities;
  pendingRequests: HarnessRequest[];
  commands?: Array<{ name: string; description?: string; argumentHint?: string; kind?: string }>;
  lastError?: HarnessErrorPayload;
};

export type HarnessInstanceConfig = {
  id: string;
  kind: string;
  label?: string;
  description?: string;
  command?: string[];
  env?: Record<string, string>;
  options?: Record<string, HarnessJsonValue>;
  models?: HarnessModel[];
  additionalModels?: HarnessModel[];
  disallowedTools?: string[];
  enabled?: boolean;
  order?: number;
  instanceSettings?: Record<string, HarnessJsonValue>;
};

export type HarnessPromptReceipt = {
  accepted: true;
  turnId: string;
  clientMessageId?: string;
};

export type HarnessTimelinePage = {
  entries: HarnessTimelineEntry[];
  nextAfterSeq: number;
  hasMore: boolean;
};

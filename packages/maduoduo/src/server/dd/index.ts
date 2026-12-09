export { createDdStore } from './store.js';
export type { DdStore, DdState } from './store.js';

export { HELP_TEXT, parseCommand } from './router.js';
export type { DdAgentMode, DdIntent, DdTailMode } from './router.js';

export { resolveTaskModel } from './model-resolution.js';
export type { ResolveTaskModelInput } from './model-resolution.js';

export { compactExecutionReport, reportSections } from './report-summary.js';
export type { CompactExecutionReportOptions, ReportSections, ReportSectionKey } from './report-summary.js';

export { createOpencodeHttpClient, normalizePromptModel } from './opencode.js';
export type {
  OpenCodeClientFactory,
  OpenCodeHttpClient,
  OpenCodeHttpClientDeps,
  OpenCodeHttpResult,
  PromptModel,
  PromptPart,
} from './opencode.js';

export { createDdExecution, extractText, isTerminalAssistantFinish } from './execution.js';
export type {
  CreateDdExecutionOptions,
  DdCompactResult,
  DdContext,
  DdCreateSessionResult,
  DdEnv,
  DdExecution,
  DdLogger,
  DdRunTaskArgs,
  DdRunTaskResult,
  DdSessionSummary,
} from './execution.js';

export { createDdRuntime } from './runtime.js';
export type {
  DdCardActionToast,
  DdFeishuClient,
  DdFeishuConfig,
  DdFeishuCredentials,
  DdFeishuReceiveConfig,
  DdFeishuSendResult,
  DdFeishuStore,
  DdFeishuTarget,
  DdFeishuUploadResult,
  DdIncoming,
  DdRuntime,
  DdRuntimeConfig,
  DdRuntimeDeps,
  DdRuntimeStatus,
} from './runtime.js';

export { registerDdRoutes } from './routes.js';
export type {
  DdRouteApp,
  DdRouteHandler,
  DdRouteRequest,
  DdRouteResponse,
  DdRouteRuntime,
  RegisterDdRoutesOptions,
} from './routes.js';

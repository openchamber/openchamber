import path from 'node:path';
import { z } from 'zod';
import { readEnterprisePolicy, type EnterprisePolicy } from '../enterprise-mode.js';
import { HOOK_EVENT_NAMES, HookValidationError } from './events.js';
import type { HookEventName } from './events.js';
import { HOOKS_EVENT_ROUTE } from './plugin.js';
import { hookFailureCode, readHookResultNotice } from './result-notice.js';
import { HOOK_NOTICE_LIMIT_BYTES, SENSITIVE_HOOK_TEXT } from './plugin-contract.js';
import { HookStorageError } from './runtime.js';
import type { HookProject, HooksRuntime, HookScope } from './runtime.js';
import type { HookRunOutcome, HookRunResult, HookRunner } from './runner.js';
import { STOP_BLOCK_WARNING } from './runner.js';
import type { MetadataDecider } from '../openchamber-sessions/session-metadata-store.js';
import type { JsonValue } from '../magic-prompts/runtime.js';
import type { Application, ExpressFactory, QueryValue, Request, RequestHandler } from '../shared/http-contracts.js';

class RequestError extends Error {
  status: number;
  code: string;

  constructor(status: number, message: string, code: string) {
    super(message);
    this.name = 'RequestError';
    this.status = status;
    this.code = code;
  }
}

const isQueryString = (value: QueryValue | undefined): value is string => typeof value === 'string';

const singleQueryValue = (value: QueryValue | undefined, name: string) => {
  if (value === undefined) return undefined;
  const single = isQueryString(value) ? value.trim() : '';
  if (!single) throw new RequestError(400, `${name} must be one non-empty value`, 'invalid_selector');
  return single;
};

const jsonValueSchema: z.ZodType<JsonValue> = z.lazy(() => z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.null(),
  z.array(jsonValueSchema),
  z.record(z.string(), jsonValueSchema),
]));
const jsonObjectSchema = z.record(z.string(), jsonValueSchema);
const saveBodySchema = z.object({
  revision: z.string().optional(),
  hooks: z.array(jsonValueSchema),
  approveIds: z.array(z.string()).optional(),
});

const firstIssueMessage = (error: z.ZodError) => error.issues[0]?.message ?? 'is invalid';

const errorResponse = (error: Error | null, fallbackMessage: string) => {
  if (error instanceof RequestError) {
    return { status: error.status, body: { error: error.message, code: error.code } };
  }
  if (error instanceof HookValidationError) {
    return { status: 400, body: { error: error.message, code: 'invalid_hook' } };
  }
  if (error instanceof HookStorageError) {
    return { status: 409, body: { error: error.message, code: error.code } };
  }
  return {
    status: 500,
    body: { error: error?.message ? error.message : fallbackMessage },
  };
};

export interface HooksRouteDependencies {
  runtime: HooksRuntime;
}

export const registerHooksRoutes = (app: Application, { runtime }: HooksRouteDependencies) => {
  app.get('/api/hooks', async (req, res) => {
    try {
      const projectId = singleQueryValue(req.query?.projectId, 'projectId');
      const project = projectId ? await runtime.findProject(projectId) : null;
      if (projectId && !project) return res.status(404).json({ error: 'Project not found', code: 'project_not_found' });
      return res.json(await runtime.listView(project));
    } catch (cause) {
      const mapped = errorResponse(cause instanceof Error ? cause : null, 'Failed to load hooks');
      return res.status(mapped.status).json(mapped.body);
    }
  });

  app.put('/api/hooks', async (req, res) => {
    try {
      const projectId = singleQueryValue(req.query?.projectId, 'projectId');
      const scopeValue = singleQueryValue(req.query?.scope, 'scope');
      if (scopeValue !== undefined && scopeValue !== 'global' && scopeValue !== 'project') {
        throw new RequestError(400, 'scope must be "global" or "project"', 'invalid_selector');
      }
      if (scopeValue === 'project' && !projectId) {
        throw new RequestError(400, 'projectId is required for the project scope', 'invalid_selector');
      }
      if (projectId !== undefined && scopeValue === undefined) {
        throw new RequestError(400, 'scope is required with projectId', 'invalid_selector');
      }

      const body = jsonObjectSchema.safeParse(req.body);
      if (!body.success) throw new HookValidationError('Request body must be an object');
      if ('scope' in body.data || 'projectId' in body.data) {
        throw new RequestError(400, 'scope and projectId belong in the query string', 'invalid_selector');
      }
      const parsedBody = saveBodySchema.safeParse(body.data);
      if (!parsedBody.success) throw new HookValidationError(firstIssueMessage(parsedBody.error));

      const scope: HookScope = scopeValue === 'project' ? 'project' : 'global';
      let project: HookProject | null = null;
      if (projectId) {
        project = await runtime.findProject(projectId);
        if (!project) throw new RequestError(404, 'Project not found', 'project_not_found');
      }

      const saved = await runtime.saveScope({
        scope,
        project: scope === 'project' ? project : null,
        revision: parsedBody.data.revision,
        hooks: parsedBody.data.hooks,
        approveIds: parsedBody.data.approveIds,
      });
      if (scope === 'global' && project) {
        return res.json(await runtime.listView(project));
      }
      return res.json(saved);
    } catch (cause) {
      const mapped = errorResponse(cause instanceof Error ? cause : null, 'Failed to save hooks');
      return res.status(mapped.status).json(mapped.body);
    }
  });
};

const parentSessionIdSchema = z.string().trim().min(1);
const hookCallbackRequestSchema = z.object({
  event: z.enum(HOOK_EVENT_NAMES),
  directory: z.string().min(1).refine((value) => path.isAbsolute(value), 'directory must be an absolute path'),
  sessionID: z.string().min(1).optional(),
  data: jsonObjectSchema.optional(),
  inputIncomplete: z.boolean().optional(),
  skipStopNotice: z.boolean().optional(),
}).refine(({ event, sessionID, data }) => {
  if (event !== 'SubagentStart') return true;
  const parent = parentSessionIdSchema.safeParse(data?.parent_id);
  return !!sessionID?.trim() && parent.success && parent.data !== sessionID.trim();
});

const callbackOutcome = (event: HookEventName, outcome: HookRunOutcome): HookRunOutcome => {
  const sanitized: HookRunOutcome = {
    hookId: outcome.hookId,
    hookName: outcome.hookName,
    scope: outcome.scope,
    status: outcome.status,
  };
  if (outcome.exitCode !== undefined) sanitized.exitCode = outcome.exitCode;
  if (outcome.timedOut !== undefined) sanitized.timedOut = outcome.timedOut;
  if (outcome.status === 'error' && outcome.warning === true) sanitized.warning = true;
  if (outcome.reason !== undefined) sanitized.reason = outcome.reason;
  if (outcome.status === 'ok' && outcome.exitCode === 0 && !outcome.timedOut && !outcome.warning) {
    const notice = readHookResultNotice(event, outcome.notice);
    if (notice) sanitized.notice = notice;
  }
  return sanitized;
};

const callbackResponse = (event: HookEventName, result: HookRunResult) => {
  const outcomes = Array.isArray(result.outcomes) ? result.outcomes.map((entry) => callbackOutcome(event, entry)) : [];
  switch (event) {
    case 'UserPromptSubmit':
      return {
        ran: result.ran,
        blocked: result.blocked,
        additionalContext: result.additionalContext,
        outcomes,
      };
    case 'PreToolUse':
      return {
        ran: result.ran,
        blocked: result.blocked,
        updatedInput: result.hasUpdatedInput ? result.updatedInput : undefined,
        additionalContext: result.additionalContext,
        outcomes,
      };
    case 'SessionStart':
    case 'SubagentStart':
      return {
        ran: result.ran,
        additionalContext: result.additionalContext,
        outcomes,
      };
    case 'Stop':
      return { ran: result.ran, skipped: result.skipped, outcomes };
    case 'PermissionRequest':
      return {
        ran: result.ran,
        effect: result.permission?.effect,
        message: result.permission?.message,
        outcomes,
      };
    default:
      return { ran: result.ran, outcomes };
  }
};

export interface HookCallbackRouteDependencies {
  readPolicy?: () => Pick<EnterprisePolicy, 'permissionModes' | 'policyError'>;
  authorizeRequest: (req: Pick<Request, 'socket' | 'headers'>) => boolean;
  runtime: HooksRuntime;
  runner: HookRunner;
  updateSessionMetadata: (id: string, decide: MetadataDecider, options: { directory: string }) => Promise<{ changed: boolean }>;
}

const stopStamp = z.object({ sessionID: z.string(), at: z.number() });
const stopSummary = (sessionID: string, at: number, outcomes: HookRunOutcome[]): MetadataDecider => {
  const failed = outcomes.some(outcome => outcome.status !== 'ok' && !outcome.warning);
  const warned = outcomes.some(outcome => outcome.warning);
  const status = failed ? 'error' : warned ? 'warning' : 'ok';
  const unsupported = outcomes.some(outcome => outcome.warning && outcome.reason === STOP_BLOCK_WARNING);
  const publicResults = outcomes.map((outcome) => {
    const { reason, ...row } = callbackOutcome('Stop', outcome);
    if (SENSITIVE_HOOK_TEXT.test(row.hookName) || /[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(row.hookName)) row.hookName = '';
    if (SENSITIVE_HOOK_TEXT.test(row.hookId)) row.hookId = '';
    const failure = row.status === 'error' && !row.warning && !row.timedOut ? hookFailureCode(reason) : undefined;
    return failure ? { ...row, failure } : row;
  });
  const summary = { sessionID, at, count: outcomes.length, status, unsupported, outcomes: publicResults };
  if (Buffer.byteLength(JSON.stringify(summary), 'utf8') > HOOK_NOTICE_LIMIT_BYTES) summary.outcomes = [];
  return (current) => {
    const previous = stopStamp.safeParse(current?.openchamberHookStop);
    if (previous.success && previous.data.sessionID === sessionID && previous.data.at > at) return null;
    return { openchamberHookStop: summary };
  };
};

export const registerHookCallbackRoute = (
  app: Application,
  express: Pick<ExpressFactory, 'json'>,
  { authorizeRequest, runtime, runner, updateSessionMetadata, readPolicy = readEnterprisePolicy }: HookCallbackRouteDependencies,
) => {
  const authorize: RequestHandler = (req, res, next) => {
    if (!authorizeRequest(req)) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    next();
  };
  app.post(HOOKS_EVENT_ROUTE, authorize, express.json({ limit: '2mb' }), async (req, res) => {
    const parsed = hookCallbackRequestSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid hook event' });
    const startedAt = Date.now();
    try {
      const { hooks, workingDirectory } = await runtime.resolveEffectiveHooks(parsed.data.directory);
      const { event, sessionID, directory, data } = parsed.data;
      const mustAsk = () => {
        if (event !== 'PermissionRequest' || (data?.effect !== 'ask' && data?.rule_effect !== 'ask')) return false;
        const policy = readPolicy();
        return policy.policyError !== null || policy.permissionModes?.every(mode => mode === 'ask') === true;
      };
      if (hooks.length === 0) return res.json(mustAsk() ? { ran: 0, effect: 'ask' } : { ran: 0 });
      const runInput = {
        event: parsed.data.event,
        directory: parsed.data.directory,
        workingDirectory: workingDirectory ?? parsed.data.directory,
        data: parsed.data.data ?? {},
      };
      if (parsed.data.sessionID) Object.assign(runInput, { sessionID: parsed.data.sessionID });
      if (parsed.data.inputIncomplete === true) Object.assign(runInput, { inputIncomplete: true });
      const result = await runner.run(hooks, runInput);
      if ((result.permission?.effect ?? data?.effect) === 'allow' && mustAsk()) {
        return res.json(callbackResponse(event, { ...result, permission: { effect: 'ask' } }));
      }
      if (event === 'Stop' && !parsed.data.skipStopNotice && sessionID && result.outcomes.length) {
        await updateSessionMetadata(sessionID, stopSummary(sessionID, startedAt, result.outcomes), { directory })
          .catch(() => console.warn('[hooks] Could not save the Stop summary.'));
      }
      return res.json(callbackResponse(parsed.data.event, result));
    } catch {
      return res.status(500).json({ error: 'Hook evaluation failed' });
    }
  });
};

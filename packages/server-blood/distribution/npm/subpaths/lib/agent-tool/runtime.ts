import { binding } from '../../native.js';
import { AGENT_TOOL_DYNAMIC_HELPERS, buildAgentToolEntries, catalog, OPENCODE_TOOLS_REPLACED_BY_CONTROL } from '../../agent-entries.js';
import { ALL_PARAMETER_PROPERTIES, NESTED_PARAMETER_SCHEMAS } from '../../agent-fields.js';
import { leadFieldError } from '../../lead-input.js';
import { automaticTarget, automaticTargetError } from '../nodes/agent-target.js';
import { asNonEmptyString, isRecord, isString } from '../shared/guards.js';
import { workerReport } from '../pools/contracts.js';
import { OPENCHAMBER_KNOWLEDGE_ACTIONS, OPENCHAMBER_PROJECT_ACTIONS_ACTIONS, REPORT_TOOL, resolveAgentToolAction } from '../openchamber-control/actions.js';
import { createProjectActionsTool } from '../openchamber-control/project-actions.js';
import { controlErrorFields } from '../openchamber-control/error.js';
import { LEAD_COMPACTION_HOOK } from '../session-lead/agent-tool-plugin.js';
import { LEAD_POLICY_HOOK } from '../session-lead/lead-policy.js';
import { acceptInput } from './accepted-input.js';
import { ACTION_PARAMETER_NAMES, agentOnlyUsageError, unknownParameterError } from './action-parameters.js';
import { TOOL_SCHEMA_VERSION } from './answer-wait-plugin.js';
import { callContext } from './call-context.js';
import { createCallbackAddress } from './callback-address.js';
import { toolNamespaces } from './card-tools.js';
import { FETCH_WHEN_SERVER_ANSWERS, MODEL_REQUEST_HOOKS, REPORT_SUBAGENT_HOOK, SUBAGENT_CONTEXT_HOOK } from './gated-tools.js';
import { keepResponseAlive } from './keep-alive.js';
import { PLAN_SAVE_NOTE_HELPER } from './knowledge-guidance.js';
import { POOL_CALL_NAMES_HELPER, POOL_CALL_NAMES_HOOK, readAgentCall } from './pool-call-names.js';
import type * as API from '../../../contracts/lib/agent-tool/runtime.js';
export type * from '../../../contracts/lib/agent-tool/runtime.js';
export { managedPermissionRules } from './gated-tools.js';
export { AGENT_TOOL_DYNAMIC_HELPERS, buildAgentToolEntries, OPENCODE_TOOLS_REPLACED_BY_CONTROL };

type Runtime = ReturnType<typeof API.createAgentToolRuntime>;
type Result = Awaited<ReturnType<Runtime['execute']>>;
type Project = ReturnType<typeof createProjectActionsTool>;
type Call = {
  action: string; input: API.AgentToolInput; note?: string; project: boolean;
  session: string | null; directory?: string; fence: string | null;
};
const hooks = {
  namespaces: toolNamespaces, build: buildAgentToolEntries, replaced: OPENCODE_TOOLS_REPLACED_BY_CONTROL,
  fetch: FETCH_WHEN_SERVER_ANSWERS, plan: PLAN_SAVE_NOTE_HELPER, pool: POOL_CALL_NAMES_HELPER,
  policy: LEAD_POLICY_HOOK, model: MODEL_REQUEST_HOOKS, names: POOL_CALL_NAMES_HOOK,
  report: REPORT_SUBAGENT_HOOK, compaction: LEAD_COMPACTION_HOOK, subagent: SUBAGENT_CONTEXT_HOOK,
};
const inputs = {
  version: TOOL_SCHEMA_VERSION, catalog, all: ALL_PARAMETER_PROPERTIES, nested: NESTED_PARAMETER_SCHEMAS,
  parameters: ACTION_PARAMETER_NAMES, guards: { isRecord, isString }, trim: asNonEmptyString,
  workerFields: workerReport.keyof().options, report: REPORT_TOOL, resolve: resolveAgentToolAction,
  knowledge: OPENCHAMBER_KNOWLEDGE_ACTIONS, projects: OPENCHAMBER_PROJECT_ACTIONS_ACTIONS,
  automaticTarget, automaticTargetError, agentOnlyUsageError, leadFieldError, unknownParameterError, readAgentCall, acceptInput,
};
const plugin = binding<(options: API.PluginOptions, parts: typeof hooks, tools: typeof catalog) => string | null>('core.agentPlugin');
const prepare = binding<(api: typeof inputs, payload: API.AgentToolPayload, execute: API.AgentToolDependencies['executeAction']) => Call | Result>('core.agentPrepare');
const result = binding<(version: number, fields: {
  action: unknown; data?: unknown; note?: string; message?: string; fields?: ReturnType<typeof controlErrorFields>;
}) => Result>('core.agentResult');
const event = binding<(value: Parameters<Runtime['processSessionEvent']>[0], trim: typeof asNonEmptyString,
  abort: Runtime['abortSession'], release: API.AgentToolDependencies['releaseAnswerWaits'], projects: Project | undefined) => void>('core.agentEvent');
const id = 'openchamber-agent-tool';
const manifest = JSON.stringify({ name: id, version: '0.0.0', private: true, type: 'module', exports: { '.': './index.js' } }, null, 2) + '\n';
const route = '/api/openchamber/agent-tool';
const message = (error: unknown) => error instanceof Error ? error.message : String(error);

export const createAgentToolRuntime: typeof API.createAgentToolRuntime = deps => {
  const { crypto, fsPromises, instanceDir, path, executeAction, resolveSessionDirectory } = deps;
  const projects = deps.projectActions ? createProjectActionsTool(deps.projectActions) : undefined;
  const address = createCallbackAddress(deps.getActiveHost);
  const directoryFor = (root: string) => path.join(root, 'agent-tool', id);
  let token: string | undefined;
  function credentials(rotate: boolean) {
    const port = deps.getActivePort();
    if (port === null || !Number.isInteger(port) || port <= 0) return null;
    if (rotate || !token) token = crypto.randomBytes(32).toString('base64url');
    return { url: `http://${address.callbackHost()}:${port}${route}`, token };
  }
  const authorizeRequest: Runtime['authorizeRequest'] = req => {
    if (!token || !address.isSameMachineAddress(req.socket?.remoteAddress)) return false;
    const header = asNonEmptyString(req.headers?.authorization);
    if (!header?.startsWith('Bearer ')) return false;
    const provided = Buffer.from(header.slice(7));
    const expected = Buffer.from(token);
    return provided.length === expected.length && crypto.timingSafeEqual(provided, expected);
  };
  const execute: Runtime['execute'] = async (payload = {}, options = {}) => {
    const request = prepare(inputs, payload, executeAction);
    if ('ok' in request) return request;
    const { action, input, session, project, fence, note } = request;
    let { directory } = request;
    if (!directory && session && resolveSessionDirectory) {
      directory = await Promise.resolve(resolveSessionDirectory(session)).then(value => asNonEmptyString(value) ?? undefined).catch(() => undefined);
    }
    try {
      const context = callContext(action, payload, session, options);
      if (fence) context.contextPoolFence = fence;
      if (project) {
        if (!projects) throw new Error('Project actions are not available on this server');
        await deps.assertWorkerAction?.(action, context);
        const data = await projects.execute(action, input, { directory: directory ?? null, sessionId: session, signal: options.signal });
        return result(TOOL_SCHEMA_VERSION, { action, data, note });
      }
      const data = await executeAction?.(action, input, directory, context);
      return result(TOOL_SCHEMA_VERSION, { action, data, note });
    } catch (error) {
      return result(TOOL_SCHEMA_VERSION, { action, message: message(error), fields: controlErrorFields(error) });
    }
  };
  const pending = new Map<string, Set<AbortController>>();
  const abortSession: Runtime['abortSession'] = value => {
    const session = asNonEmptyString(value);
    const calls = session && pending.get(session);
    if (!calls) return 0;
    for (const controller of calls) controller.abort();
    return calls.size;
  };
  return {
    pluginDirectory: directoryFor(instanceDir),
    async materializePlugin(options = {}, root = instanceDir) {
      const source = plugin(options, hooks, catalog);
      if (source === null) throw new Error('At least one OpenChamber managed tool must be enabled to inject the plugin');
      const directory = directoryFor(root);
      await fsPromises.mkdir(directory, { recursive: true });
      await fsPromises.writeFile(path.join(directory, 'package.json'), manifest, { mode: 0o600 });
      await fsPromises.writeFile(path.join(directory, 'index.js'), source, { mode: 0o600 });
      return directory;
    },
    useChildToken(value) { token = value; },
    createChildEnv() {
      const child = credentials(true);
      if (!child) throw new Error('OpenChamber listener port is unavailable for managed tool injection');
      return { OPENCHAMBER_AGENT_TOOL_URL: child.url, OPENCHAMBER_AGENT_TOOL_TOKEN: child.token };
    },
    ensureBridgeCredentials: () => credentials(false),
    authorizeRequest, execute, abortSession,
    hasProjectActions: directory => projects?.hasActions(directory) ?? Promise.resolve(false),
    processSessionEvent: value => event(value, asNonEmptyString, abortSession, deps.releaseAnswerWaits, projects),
    registerRoutes(app, express) {
      app.post<API.AgentToolPayload>(route, express.json({ limit: '1mb' }), async (req, res) => {
        if (!authorizeRequest(req)) return res.status(401).json({ error: 'Unauthorized' });
        const controller = new AbortController();
        const disconnect = () => { if (!res.writableEnded) controller.abort(); };
        req.once('aborted', disconnect);
        res.once('close', disconnect);
        const session = asNonEmptyString(req.body?.sessionID);
        const calls = session ? pending.get(session) ?? new Set<AbortController>() : undefined;
        if (session && calls) {
          calls.add(controller);
          pending.set(session, calls);
        }
        const stream = keepResponseAlive(res, deps.keepAliveMs);
        try {
          return stream.send(await execute(req.body, { signal: controller.signal, onAccepted: stream.accept }));
        } catch (error) {
          return stream.send(result(TOOL_SCHEMA_VERSION, { action: req.body?.input?.action, message: message(error) }));
        } finally {
          stream.stop();
          calls?.delete(controller);
          if (session && !calls?.size) pending.delete(session);
          req.off('aborted', disconnect);
          res.off('close', disconnect);
        }
      });
    },
  };
};

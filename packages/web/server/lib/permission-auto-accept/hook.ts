import { z } from 'zod';

import { jsonObjectSchema } from '../routing/safety-action.js';
import type { Application, ExpressFactory, Request } from '../shared/http-contracts.js';

const PLUGIN_ID = 'openchamber-permission-hook';
const ROUTE = '/api/openchamber/permission-evaluate';
const HOOK_TIMEOUT_MS = 6000;

const ALWAYS_JUDGED_ACTIONS = ['shell', 'edit', 'webfetch'];

const PLUGIN_PACKAGE_JSON = `${JSON.stringify({
  name: PLUGIN_ID,
  version: '0.0.0',
  private: true,
  type: 'module',
  exports: { '.': './index.js' },
}, null, 2)}\n`;

export const PERMISSION_HOOK_PLUGIN_HELPERS = `const PERMISSION_EVALUATE_ROUTE = ${JSON.stringify(ROUTE)}
const PERMISSION_HOOK_TIMEOUT_MS = ${HOOK_TIMEOUT_MS}
const PERMISSION_MODES = new Set(["ask", "safety", "auto"])
const ALWAYS_JUDGED_ACTIONS = new Set(${JSON.stringify(ALWAYS_JUDGED_ACTIONS)})

// The session's own mode, else the nearest ancestor's; null when no session in the chain has one.
const permissionModeOf = async (ctx, sessionID) => {
  const seen = new Set()
  let current = sessionID
  while (current && !seen.has(current)) {
    seen.add(current)
    const response = await ctx.session.get({ sessionID: current })
    const info = response?.data ?? response
    const mode = info?.metadata?.permissions?.mode
    if (PERMISSION_MODES.has(mode)) return mode
    const linked = info?.metadata?.openchamber?.parentID
    current = typeof info?.parentID === "string" ? info.parentID : typeof linked === "string" ? linked : null
  }
  return null
}

// MCP tools ask with their arguments under metadata.input.
const isMcpPermission = (event) => {
  const input = event.metadata?.input
  return Boolean(input) && typeof input === "object" && !Array.isArray(input)
}

const isAlwaysJudged = (event) => ALWAYS_JUDGED_ACTIONS.has(event.action) || isMcpPermission(event)

const askSafetyNet = async (target, event) => {
  const response = await fetch(target.url, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer " + target.token },
    body: JSON.stringify({
      sessionID: event.sessionID,
      agent: event.agent,
      action: event.action,
      resources: event.resources,
      metadata: event.metadata,
      source: event.source,
      effect: event.effect,
    }),
    signal: AbortSignal.timeout(PERMISSION_HOOK_TIMEOUT_MS),
  })
  if (!response.ok) return null
  return await response.json()
}
`;

export const createPermissionHookSetupCode = ({ callbackExpr, isActiveExpr = 'true' }: { callbackExpr: string; isActiveExpr?: string }) => `    await ctx.permission.hook("evaluate", async (event) => {
      if (event.effect !== "allow" && event.effect !== "ask") return
      if (!(${isActiveExpr})) return
      let mode = null
      try {
        mode = await permissionModeOf(ctx, event.sessionID)
      } catch {
        if (isAlwaysJudged(event)) event.effect = "ask"
        return
      }
      if (mode === "auto") {
        event.effect = "allow"
        return
      }
      if (mode !== "safety") return
      if (event.effect === "allow" && !isAlwaysJudged(event)) return
      let answer = null
      try {
        const target = (${callbackExpr})
        if (target) answer = await askSafetyNet(target, event)
      } catch {}
      if (answer?.effect === "allow") {
        event.effect = "allow"
        return
      }
      event.effect = "ask"
      if (typeof answer?.message === "string" && answer.message) event.message = answer.message
    })`;

const PLUGIN_SOURCE = `${PERMISSION_HOOK_PLUGIN_HELPERS}
const permissionCallback = () => {
  const base = process.env.OPENCHAMBER_AGENT_TOOL_URL
  const token = process.env.OPENCHAMBER_AGENT_TOOL_TOKEN
  if (!base || !token || !URL.canParse(base)) return null
  return { url: new URL(PERMISSION_EVALUATE_ROUTE, base).href, token }
}

export default {
  id: ${JSON.stringify(PLUGIN_ID)},
  setup: async (ctx) => {
${createPermissionHookSetupCode({ callbackExpr: 'permissionCallback()' })}
  },
}
`;

export const permissionHookEventSchema = z.object({
  sessionID: z.string().min(1),
  agent: z.string().optional(),
  action: z.string().min(1),
  resources: z.array(z.string()),
  metadata: jsonObjectSchema.optional(),
  source: z.object({ type: z.string(), messageID: z.string().min(1), id: z.string().min(1) }).optional(),
  effect: z.enum(['allow', 'ask']),
});
export type PermissionHookEvent = z.infer<typeof permissionHookEventSchema>;

export interface PermissionHookAnswer {
  effect: 'allow' | 'ask';
  message?: string;
}

export interface PermissionHookPluginDependencies {
  fsPromises: Pick<typeof import('node:fs/promises'), 'mkdir' | 'writeFile'>;
  path: Pick<typeof import('node:path'), 'join'>;
  instanceDir: string;
}

export const materializePermissionHookPlugin = async ({ fsPromises, path, instanceDir }: PermissionHookPluginDependencies) => {
  const pluginDirectory = path.join(instanceDir, 'permission-hook', PLUGIN_ID);
  await fsPromises.mkdir(pluginDirectory, { recursive: true });
  await fsPromises.writeFile(path.join(pluginDirectory, 'package.json'), PLUGIN_PACKAGE_JSON, { mode: 0o600 });
  await fsPromises.writeFile(path.join(pluginDirectory, 'index.js'), PLUGIN_SOURCE, { mode: 0o600 });
  return pluginDirectory;
};

export interface PermissionEvaluateRouteDependencies {
  authorizeRequest: (req: Pick<Request, 'socket' | 'headers'>) => boolean;
  evaluate: (event: PermissionHookEvent) => Promise<PermissionHookAnswer>;
}

export const registerPermissionEvaluateRoute = (app: Application, express: Pick<ExpressFactory, 'json'>, { authorizeRequest, evaluate }: PermissionEvaluateRouteDependencies) => {
  app.post(ROUTE, express.json({ limit: '2mb' }), async (req, res) => {
    if (!authorizeRequest(req)) return res.status(401).json({ error: 'Unauthorized' });
    const event = permissionHookEventSchema.safeParse(req.body);
    if (!event.success) return res.status(400).json({ error: 'Invalid permission event' });
    try {
      return res.json(await evaluate(event.data));
    } catch {
      return res.json({ effect: 'ask' });
    }
  });
};

import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';

import { overlayEnvironment } from './variables.js';
import type { EnvironmentRuntime } from './runtime.js';
import type { Application, ExpressFactory, Request } from '../shared/http-contracts.js';

const PLUGIN_ID = 'openchamber-agent-shell-env';
const ROUTE = '/api/openchamber/agent-shell-environment';
const HOOK_TIMEOUT_MS = 20_000;

const PLUGIN_PACKAGE_JSON = `${JSON.stringify({
  name: PLUGIN_ID,
  version: '0.0.0',
  private: true,
  type: 'module',
  exports: { '.': './index.js' },
}, null, 2)}\n`;

export const AGENT_SHELL_PLUGIN_HELPERS = `const AGENT_SHELL_ENVIRONMENT_ROUTE = ${JSON.stringify(ROUTE)}
const AGENT_SHELL_HOOK_TIMEOUT_MS = ${HOOK_TIMEOUT_MS}

const askProjectEnvironment = async (target, invocation, base, shell) => {
  const response = await fetch(target.url, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer " + target.token },
    body: JSON.stringify({ directory: invocation.cwd, base, env: invocation.env, shell }),
    signal: AbortSignal.timeout(AGENT_SHELL_HOOK_TIMEOUT_MS),
  })
  if (!response.ok) return null
  return await response.json()
}
`;

export const createAgentShellSetupCode = ({ callbackExpr, storePowerShell = false }: {
  callbackExpr: string;
  storePowerShell?: boolean;
}) => `    if (ctx.shell?.hook) await ctx.shell.hook("create.before", async (invocation) => {
      if (typeof invocation?.cwd !== "string" || !invocation.env || typeof invocation.env !== "object") return
      try {
        const target = (${callbackExpr})
        if (!target) return
        const useStorePowerShell = ${storePowerShell} && process.platform === "win32" && !process.env.SHELL
        const answer = await askProjectEnvironment(target, invocation, ctx.location?.directory, useStorePowerShell ? invocation.shell : undefined)
        if (useStorePowerShell && typeof answer?.shell === "string") invocation.shell = answer.shell
        const changes = answer?.env
        if (!changes || typeof changes !== "object") return
        for (const [name, value] of Object.entries(changes)) if (typeof value === "string") invocation.env[name] = value
      } catch {}
    })`;

const PLUGIN_SOURCE = `${AGENT_SHELL_PLUGIN_HELPERS}
const agentShellCallback = () => {
  const base = process.env.OPENCHAMBER_AGENT_TOOL_URL
  const token = process.env.OPENCHAMBER_AGENT_TOOL_TOKEN
  if (!base || !token || !URL.canParse(base)) return null
  return { url: new URL(AGENT_SHELL_ENVIRONMENT_ROUTE, base).href, token }
}

export default {
  id: ${JSON.stringify(PLUGIN_ID)},
  setup: async (ctx) => {
${createAgentShellSetupCode({ callbackExpr: 'agentShellCallback()', storePowerShell: true })}
  },
}
`;

export const materializeAgentShellPlugin = async ({ fsPromises, path: pathModule, instanceDir }: {
  fsPromises: Pick<typeof import('node:fs/promises'), 'mkdir' | 'writeFile'>;
  path: Pick<typeof import('node:path'), 'join'>;
  instanceDir: string;
}) => {
  const pluginDirectory = pathModule.join(instanceDir, 'agent-shell-env', PLUGIN_ID);
  await fsPromises.mkdir(pluginDirectory, { recursive: true });
  await fsPromises.writeFile(pathModule.join(pluginDirectory, 'package.json'), PLUGIN_PACKAGE_JSON, { mode: 0o600 });
  await fsPromises.writeFile(pathModule.join(pluginDirectory, 'index.js'), PLUGIN_SOURCE, { mode: 0o600 });
  return pluginDirectory;
};

export const agentShellRequestSchema = z.object({
  directory: z.string().min(1),
  base: z.string().min(1).optional(),
  env: z.record(z.string(), z.string().optional()),
  shell: z.string().optional(),
});

type AgentShellRequest = z.infer<typeof agentShellRequestSchema>;

const workingDirectory = ({ directory, base }: AgentShellRequest) => {
  if (directory === '~' || directory.startsWith('~/')) return path.join(os.homedir(), directory.slice(1));
  if (path.isAbsolute(directory)) return directory;
  return base && path.isAbsolute(base) ? path.resolve(base, directory) : null;
};

// external: https://github.com/anomalyco/opencode/blob/v2.4.4/packages/core/src/shell.ts A command for another machine starts from an environment without the local process variables, PATH included.
const runsOnThisMachine = (env: AgentShellRequest['env']) => Object.keys(env).some((name) => name.toUpperCase() === 'PATH');

export const agentShellChanges = async (runtime: Pick<EnvironmentRuntime, 'forAgentShell'>, request: AgentShellRequest) => {
  if (!runsOnThisMachine(request.env)) return {};
  const directory = workingDirectory(request);
  const variables = directory ? await runtime.forAgentShell(directory) : null;
  if (!variables) return {};
  const next = overlayEnvironment(request.env, variables);
  return Object.fromEntries(Object.entries(next).filter((entry): entry is [string, string] => (
    typeof entry[1] === 'string' && entry[1] !== request.env[entry[0]]
  )));
};

export const registerAgentShellEnvironmentRoute = (app: Application, express: Pick<ExpressFactory, 'json'>, { authorizeRequest, runtime, storePowerShell }: {
  authorizeRequest: (req: Pick<Request, 'socket' | 'headers'>) => boolean;
  runtime: Pick<EnvironmentRuntime, 'forAgentShell'>;
  storePowerShell: (request: AgentShellRequest) => Promise<string | undefined>;
}) => {
  app.post(ROUTE, express.json({ limit: '2mb' }), async (req, res) => {
    if (!authorizeRequest(req)) return res.status(401).json({ error: 'Unauthorized' });
    const request = agentShellRequestSchema.safeParse(req.body);
    if (!request.success) return res.status(400).json({ error: 'Invalid shell command' });
    const [env, shell] = await Promise.all([
      agentShellChanges(runtime, request.data),
      runsOnThisMachine(request.data.env) ? storePowerShell(request.data) : undefined,
    ]);
    return res.json({ env, shell });
  });
};

import os from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { z } from 'zod';
import { binding } from '../../native.js';
import { isString } from '../shared/object-guards.js';
import { overlayEnvironment, type ProcessEnvironment } from './variables.js';
import type * as API from '../../../contracts/lib/environment/agent-shell.js';

const name = 'openchamber-agent-shell-env';
const manifest = JSON.stringify({ name, version: '0.0.0', private: true, type: 'module', exports: { '.': './index.js' } }, null, 2);
const local = binding<(env: ProcessEnvironment) => boolean>('environment.local');
const setup = binding<(expression: string, powershell: boolean) => string>('environment.setup');
const plugin = binding<(setup: string) => string>('environment.plugin');
export const AGENT_SHELL_PLUGIN_HELPERS = binding<() => string>('environment.helpers')();
export const createAgentShellSetupCode: typeof API.createAgentShellSetupCode = ({ callbackExpr, storePowerShell = false }) =>
  setup(callbackExpr, storePowerShell);
const source = plugin(setup('agentShellCallback()', true));
export const materializeAgentShellPlugin: typeof API.materializeAgentShellPlugin = async ({ fsPromises, path, instanceDir }) => {
  const dir = path.join(instanceDir, 'agent-shell-env', name);
  await fsPromises.mkdir(dir, { recursive: true });
  await fsPromises.writeFile(path.join(dir, 'package.json'), `${manifest}\n`, { mode: 0o600 });
  await fsPromises.writeFile(path.join(dir, 'index.js'), source, { mode: 0o600 });
  return dir;
};
export const agentShellRequestSchema: typeof API.agentShellRequestSchema = z.object({
  directory: z.string().min(1), base: z.string().min(1).optional(),
  env: z.record(z.string(), z.string().optional()), shell: z.string().optional(),
});
function location(directory: string, base?: string) {
  if (directory === '~' || directory.startsWith('~/')) return join(os.homedir(), directory.slice(1));
  if (isAbsolute(directory)) return directory;
  return base && isAbsolute(base) ? resolve(base, directory) : null;
}
export const agentShellChanges: typeof API.agentShellChanges = async (runtime, { env, directory, base }) => {
  if (!local(env)) return {};
  const cwd = location(directory, base);
  const variables = cwd && await runtime.forAgentShell(cwd);
  if (!variables) return {};
  return Object.fromEntries(Object.entries(overlayEnvironment(env, variables))
    .filter((pair): pair is [string, string] => isString(pair[1]) && pair[1] !== env[pair[0]]));
};
export const registerAgentShellEnvironmentRoute: typeof API.registerAgentShellEnvironmentRoute = (app, express, options) => {
  const { authorizeRequest, runtime, storePowerShell } = options;
  app.post('/api/openchamber/agent-shell-environment', express.json({ limit: '2mb' }), async (req, res) => {
    if (!authorizeRequest(req)) return res.status(401).json({ error: 'Unauthorized' });
    const request = agentShellRequestSchema.safeParse(req.body).data;
    if (!request) return res.status(400).json({ error: 'Invalid shell command' });
    const [env, shell] = await Promise.all([
      agentShellChanges(runtime, request), local(request.env) ? storePowerShell(request) : undefined,
    ]);
    return res.json({ env, shell });
  });
};

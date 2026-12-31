import { isAbsolute } from 'node:path';
import { binding } from '../../native.js';
import { isHubRequest } from '../upstreams/own-origin.js';
import { machineMcpUpdate, publicMachineMcp } from './machine-mcp.js';
import { takeAgentWriteGuard } from './agent-override.js';
import { buildAppliedResponse } from './config-mutation-response.js';
import type { registerConfigEntityRoutes as Register } from '../../../contracts/lib/opencode/config-entity-routes.js';
import type { Request, Response } from '../shared/http-contracts.js';

const io = { entityRoute: true, isAbsolute, isHubRequest, machineMcpUpdate, publicMachineMcp, buildAppliedResponse, String,
  names: (value: unknown) => [value].flat().filter(name => typeof name === 'string' && name.length),
  includes: (error: Error, word: string) => Boolean(error.message?.includes(word)),
};
const route = binding<(ports: typeof io, action: string, req: Request, res: Response, ...args: unknown[]) => Response | void>('config.route');
export const registerConfigEntityRoutes: typeof Register = (app, dependencies) => {
  const { resolveOptionalProjectDirectory } = dependencies;
  const { getAgentSources, getAgentConfig, getAgentPermissions, listDisabledAgents, createAgent, updateAgent, deleteAgent,
    getCommandSources, getCommandConfig, createCommand, updateCommand, deleteCommand, listMcpConfigs, getMcpConfig,
    createMcpConfig, updateMcpConfig, deleteMcpConfig, listSnippets, getSnippet, createSnippet, updateSnippet,
    deleteSnippet, expandSnippets, previewSnippet } = dependencies;
  const actions = { getAgentSources, getAgentConfig, getAgentPermissions, listDisabledAgents, createAgent, updateAgent, deleteAgent,
    getCommandSources, getCommandConfig, createCommand, updateCommand, deleteCommand, listMcpConfigs, getMcpConfig,
    createMcpConfig, updateMcpConfig, deleteMcpConfig, listSnippets, getSnippet, createSnippet, updateSnippet,
    deleteSnippet, expandSnippets, previewSnippet };
  const handler = (action: string) => async (req: Request, res: Response) => {
    try {
      const guard = action === 'updateAgent' ? takeAgentWriteGuard(req.body) : undefined;
      const body = req.body;
      const create = action === 'createAgent' || action === 'createCommand' || action === 'createMcpConfig';
      const fields = create ? split(action === 'createMcpConfig' ? body || {} : body) : undefined;
      const resolved = await resolveOptionalProjectDirectory(req);
      return route(io, action, req, res, actions, resolved, guard, fields, body);
    } catch (error) {
      return route(io, 'error', req, res, action, error);
    }
  };
  const agent = '/api/config/agents/:name';
  const command = '/api/config/commands/:name';
  const mcp = '/api/config/mcp';
  const machine = '/api/config/machine-mcp';
  const snippet = '/api/config/snippets';
  app.use([agent, command], (req: Request, res, next) => route(io, 'validate', req, res, next));
  app.get('/api/config/disabled-agents', handler('listDisabledAgents'));
  app.get(agent, handler('getAgentSources'));
  app.get(`${agent}/config`, handler('getAgentConfig'));
  app.get(`${agent}/permissions`, handler('getAgentPermissions'));
  app.post(agent, handler('createAgent'));
  app.patch(agent, handler('updateAgent'));
  app.delete(agent, handler('deleteAgent'));
  app.get([mcp, machine], handler('listMcpConfigs'));
  app.get([`${mcp}/:name`, `${machine}/:name`], handler('getMcpConfig'));
  app.post(`${mcp}/:name`, handler('createMcpConfig'));
  app.patch(`${mcp}/:name`, handler('updateMcpConfig'));
  app.delete(`${mcp}/:name`, handler('deleteMcpConfig'));
  app.get(command, handler('getCommandSources'));
  app.get(`${command}/config`, handler('getCommandConfig'));
  app.get('/api/config/command-configs', handler('batch'));
  app.post(command, handler('createCommand'));
  app.patch(command, handler('updateCommand'));
  app.delete(command, handler('deleteCommand'));
  app.get(snippet, handler('listSnippets'));
  app.post(`${snippet}/expand`, handler('expandSnippets'));
  app.get(`${snippet}/:name`, handler('getSnippet'));
  app.post(`${snippet}/:name`, handler('createSnippet'));
  app.patch(`${snippet}/:name`, handler('updateSnippet'));
  app.delete(`${snippet}/:name`, handler('deleteSnippet'));
};
function split(body: unknown) {
  if (body == null) throw new TypeError(`Cannot destructure property 'scope' of 'req.body' as it is ${body}.`);
  const { scope, ...config }: { scope?: unknown } = Object(body);
  return { scope, config };
}

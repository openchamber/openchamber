import { z } from 'zod';
import { isSecureOrLocalConnection } from '../security/client-address.js';
import { isString } from '../shared/guards.js';
import { isHubRequest } from '../upstreams/own-origin.js';
import { claudeSignIn } from './claude-sign-in.js';
import { EnvironmentPatchError, SecretExistsError, isProjectId, parseProjectPatch, parseUserPatch } from './store.js';
import { isSecretName, isSecretValue } from './variables.js';
import type * as API from '../../../contracts/lib/environment/routes.js';
export type { EnvironmentRouteApp } from '../../../contracts/lib/environment/routes.js';

type Handler = Parameters<API.EnvironmentRouteApp['get']>[1];
type Req = Parameters<Handler>[0];
type Res = Parameters<Handler>[1];
const update = z.object({ secrets: z.union([z.record(z.string(), z.unknown()), z.array(z.unknown())]) });
export const registerEnvironmentRoutes: typeof API.registerEnvironmentRoutes = (app, {
  store, runtime, listProjects, readClaudeConfigDir, onClaudeConfigChanged, isManagedOpenCode, openCodeSharesFilesystem,
}) => {
  const withAccess = <T extends object>(req: Req, body: T) => ({ ...body, canSaveSecrets: store.savesSecrets && isSecureOrLocalConnection(req) });
  function refuseSecrets(req: Req, res: Res) {
    const written = Object.entries(update.safeParse(req.body).data?.secrets ?? {}).filter(([, value]) => value !== null);
    if (written.length && !isSecureOrLocalConnection(req)) {
      return res.status(403).json({ code: 'insecure_connection',
        error: 'This window reaches OpenChamber over plain HTTP from another computer, so the secret was not saved. Open OpenChamber over HTTPS, through the relay, or on the computer it runs on.' });
    }
    if (written.some(([name, value]) => !isSecretName(name) || !isString(value) || !isSecretValue(value))) {
      return res.status(400).json({ error: 'A saved secret needs a name of at most 64 letters, digits and underscores, and a value of 1 to 16,000 characters without a NUL character.' });
    }
  }
  const guarded = (fallback: string, run: Handler): Handler => async (req, res) => {
    if (isHubRequest(req)) {
      return res.status(403).json({ error: 'Environment variables and saved secrets are set in OpenChamber on this machine itself.', code: 'host_only_route' });
    }
    try { return await run(req, res); } catch (error) {
      if (error instanceof SecretExistsError) return res.status(409).json({ error: error.message, code: 'secret_exists' });
      const status = error instanceof EnvironmentPatchError ? 400 : 500;
      return res.status(status).json({ error: error instanceof Error ? error.message : fallback });
    }
  };
  const project = (fallback: string, run: (id: string, req: Req, res: Res) => Promise<Res | void>) => guarded(fallback, async (req, res) => {
    const { projectId: id } = req.params;
    if (!isProjectId(id)) return res.status(400).json({ error: 'Invalid project id' });
    return await run(id, req, res) ?? res.json(withAccess(req, { ...store.describeProject(id), status: runtime.projectStatus(id) }));
  });
  app.get('/api/environment', guarded('Failed to read environment variables', (req, res) => res.json(withAccess(req, store.describeUser()))));
  app.put('/api/environment', guarded('Failed to save environment variables', async (req, res) => {
    const refused = refuseSecrets(req, res);
    if (refused) return refused;
    const patch = parseUserPatch(req.body);
    const claude = !!patch.variables && Object.hasOwn(patch.variables, 'CLAUDE_CONFIG_DIR');
    const before = claude ? readClaudeConfigDir?.() : undefined;
    const result = await store.updateUser(patch);
    if (claude && readClaudeConfigDir?.() !== before) onClaudeConfigChanged?.();
    return res.json(withAccess(req, result));
  }));
  app.get('/api/environment/claude-sign-in', guarded('Failed to read the Claude sign-in command', (req, res) => {
    const { home } = req.query;
    if (!openCodeSharesFilesystem()) return res.json({ command: null });
    if (isString(home)) return res.json(claudeSignIn(home));
    return res.json(isManagedOpenCode() ? claudeSignIn(readClaudeConfigDir?.() || null) : { command: null });
  }));
  app.get('/api/environment/projects/:projectId', project('Failed to read project environment', async () => {}));
  app.put('/api/environment/projects/:projectId', project('Failed to save project environment', async (id, req, res) => {
    const refused = refuseSecrets(req, res);
    if (refused) return refused;
    const patch = parseProjectPatch(req.body);
    await store.updateProject(id, patch);
    if (patch.variables !== undefined || patch.command !== undefined) runtime.invalidateProject(id);
  }));
  app.post('/api/environment/projects/:projectId/reload', project('Failed to run the environment command', async (id, _req, res) => {
    const found = (await listProjects()).find(entry => entry.id === id);
    if (!found) return res.status(404).json({ error: 'Project not found' });
    await runtime.reloadProject(id, found.path);
  }));
};

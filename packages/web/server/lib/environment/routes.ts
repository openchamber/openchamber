import type { IncomingMessage } from 'node:http';
import { z } from 'zod';

import { EnvironmentPatchError, SecretExistsError, isProjectId, parseProjectPatch, parseUserPatch } from './store.js';
import type { EnvironmentStore } from './store.js';
import type { EnvironmentRuntime } from './runtime.js';
import type { Query, Response } from '../shared/http-contracts.js';
import { isString } from '../shared/guards.js';
import { isSecureOrLocalConnection } from '../security/client-address.js';
import { isHubRequest } from '../upstreams/own-origin.js';
import { claudeSignIn } from './claude-sign-in.js';
import type { ClaudeSignIn } from './claude-sign-in.js';
import { isSecretName, isSecretValue } from './variables.js';

type ProjectView = ReturnType<EnvironmentStore['describeProject']> & { status: ReturnType<EnvironmentRuntime['projectStatus']> };
type SecretAccess = { canSaveSecrets: boolean };
type EnvironmentResponseBody = (ReturnType<EnvironmentStore['describeUser']> & SecretAccess) | (ProjectView & SecretAccess) | ClaudeSignIn | { error: string; code?: string };
type EnvironmentResponse = Response<EnvironmentResponseBody>;
type EnvironmentRequest = Pick<IncomingMessage, 'headers' | 'socket'> & { params: { projectId: string }; query: Query; body: unknown };
type EnvironmentHandler = (req: EnvironmentRequest, res: EnvironmentResponse) =>
  EnvironmentResponse | undefined | Promise<EnvironmentResponse | undefined>;

const INSECURE_SECRET_REFUSAL = {
  error: 'This window reaches OpenChamber over plain HTTP from another computer, so the secret was not saved. Open OpenChamber over HTTPS, through the relay, or on the computer it runs on.',
  code: 'insecure_connection',
};

const HUB_REFUSAL = {
  error: 'Environment variables and saved secrets are set in OpenChamber on this machine itself.',
  code: 'host_only_route',
};

const refusesHub = (handler: EnvironmentHandler): EnvironmentHandler => (req, res) => (
  isHubRequest(req) ? res.status(403).json(HUB_REFUSAL) : handler(req, res)
);

const SECRET_RULES_REFUSAL = 'A saved secret needs a name of at most 64 letters, digits and underscores, and a value of 1 to 16,000 characters without a NUL character.';

const secretsInUpdate = z.object({ secrets: z.union([z.record(z.string(), z.unknown()), z.array(z.unknown())]) });
type SecretWrites = [name: string, value: unknown][];

const writesSecretOverPlainNetwork = (req: EnvironmentRequest, writes: SecretWrites) => (
  writes.some(([, value]) => value !== null) && !isSecureOrLocalConnection(req)
);

const breaksSecretRules = (writes: SecretWrites) => writes
  .some(([name, value]) => value !== null && !(isSecretName(name) && isString(value) && isSecretValue(value)));

export interface EnvironmentRouteApp {
  get: (path: string, handler: EnvironmentHandler) => void;
  put: (path: string, handler: EnvironmentHandler) => void;
  post: (path: string, handler: EnvironmentHandler) => void;
}

export const registerEnvironmentRoutes = (app: EnvironmentRouteApp, { store, runtime, listProjects, readClaudeConfigDir, onClaudeConfigChanged, isManagedOpenCode, openCodeSharesFilesystem }: {
  store: EnvironmentStore;
  runtime: Pick<EnvironmentRuntime, 'projectStatus' | 'invalidateProject' | 'reloadProject'>;
  listProjects: () => Promise<{ id: string; path: string }[]>;
  readClaudeConfigDir?: () => string | undefined;
  onClaudeConfigChanged?: () => void;
  isManagedOpenCode: () => boolean;
  openCodeSharesFilesystem: () => boolean;
}) => {
  const withSecretAccess = <Body extends object>(req: EnvironmentRequest, body: Body): Body & SecretAccess => (
    { ...body, canSaveSecrets: store.savesSecrets && isSecureOrLocalConnection(req) }
  );

  const refuseSecretWrite = (req: EnvironmentRequest, res: EnvironmentResponse) => {
    const writes = Object.entries(secretsInUpdate.safeParse(req.body).data?.secrets ?? {});
    if (writesSecretOverPlainNetwork(req, writes)) return res.status(403).json(INSECURE_SECRET_REFUSAL);
    if (breaksSecretRules(writes)) return res.status(400).json({ error: SECRET_RULES_REFUSAL });
    return null;
  };

  const respondWithError = (res: EnvironmentResponse, cause: unknown, fallback: string) => {
    if (cause instanceof SecretExistsError) return res.status(409).json({ error: cause.message, code: 'secret_exists' });
    if (cause instanceof EnvironmentPatchError) return res.status(400).json({ error: cause.message });
    return res.status(500).json({ error: cause instanceof Error ? cause.message : fallback });
  };

  const projectView = (projectId: string) => ({
    ...store.describeProject(projectId),
    status: runtime.projectStatus(projectId),
  });

  const requireProjectId = (req: EnvironmentRequest, res: EnvironmentResponse) => {
    const { projectId } = req.params;
    if (isProjectId(projectId)) return projectId;
    res.status(400).json({ error: 'Invalid project id' });
    return null;
  };

  app.get('/api/environment', refusesHub((req, res) => {
    try {
      return res.json(withSecretAccess(req, store.describeUser()));
    } catch (error) {
      return respondWithError(res, error, 'Failed to read environment variables');
    }
  }));

  app.put('/api/environment', refusesHub(async (req, res) => {
    try {
      const refused = refuseSecretWrite(req, res);
      if (refused) return refused;
      const patch = parseUserPatch(req.body);
      const touchesClaude = Boolean(patch.variables && Object.hasOwn(patch.variables, 'CLAUDE_CONFIG_DIR'));
      const before = touchesClaude ? readClaudeConfigDir?.() : undefined;
      const result = await store.updateUser(patch);
      if (touchesClaude && readClaudeConfigDir?.() !== before) onClaudeConfigChanged?.();
      return res.json(withSecretAccess(req, result));
    } catch (error) {
      return respondWithError(res, error, 'Failed to save environment variables');
    }
  }));

  app.get('/api/environment/claude-sign-in', refusesHub((req, res) => {
    try {
      const { home } = req.query;
      if (!openCodeSharesFilesystem()) return res.json({ command: null });
      if (isString(home)) return res.json(claudeSignIn(home));
      return res.json(isManagedOpenCode() ? claudeSignIn(readClaudeConfigDir?.() || null) : { command: null });
    } catch (error) {
      return respondWithError(res, error, 'Failed to read the Claude sign-in command');
    }
  }));

  app.get('/api/environment/projects/:projectId', refusesHub((req, res) => {
    const projectId = requireProjectId(req, res);
    if (!projectId) return undefined;
    try {
      return res.json(withSecretAccess(req, projectView(projectId)));
    } catch (error) {
      return respondWithError(res, error, 'Failed to read project environment');
    }
  }));

  app.put('/api/environment/projects/:projectId', refusesHub(async (req, res) => {
    const projectId = requireProjectId(req, res);
    if (!projectId) return undefined;
    try {
      const refused = refuseSecretWrite(req, res);
      if (refused) return refused;
      const patch = parseProjectPatch(req.body);
      await store.updateProject(projectId, patch);
      if (patch.variables !== undefined || patch.command !== undefined) runtime.invalidateProject(projectId);
      return res.json(withSecretAccess(req, projectView(projectId)));
    } catch (error) {
      return respondWithError(res, error, 'Failed to save project environment');
    }
  }));

  app.post('/api/environment/projects/:projectId/reload', refusesHub(async (req, res) => {
    const projectId = requireProjectId(req, res);
    if (!projectId) return undefined;
    try {
      const project = (await listProjects()).find((entry) => entry.id === projectId);
      if (!project) return res.status(404).json({ error: 'Project not found' });
      await runtime.reloadProject(projectId, project.path);
      return res.json(withSecretAccess(req, projectView(projectId)));
    } catch (error) {
      return respondWithError(res, error, 'Failed to run the environment command');
    }
  }));
};

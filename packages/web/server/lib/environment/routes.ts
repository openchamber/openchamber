import { EnvironmentPatchError, isProjectId, parseProjectPatch, parseUserPatch } from './store.js';
import type { EnvironmentStore } from './store.js';
import type { EnvironmentRuntime } from './runtime.js';
import type { Query, Response } from '../shared/http-contracts.js';
import { isString } from '../shared/guards.js';
import { claudeSignIn } from './claude-sign-in.js';
import type { ClaudeSignIn } from './claude-sign-in.js';

type ProjectView = ReturnType<EnvironmentStore['describeProject']> & { status: ReturnType<EnvironmentRuntime['projectStatus']> };
type EnvironmentResponseBody = ReturnType<EnvironmentStore['describeUser']> | ProjectView | ClaudeSignIn | { error: string };
type EnvironmentResponse = Response<EnvironmentResponseBody>;
type EnvironmentRequest = { params: { projectId: string }; query: Query; body: unknown };
type EnvironmentHandler = (req: EnvironmentRequest, res: EnvironmentResponse) =>
  EnvironmentResponse | undefined | Promise<EnvironmentResponse | undefined>;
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
  const respondWithError = (res: EnvironmentResponse, cause: unknown, fallback: string) => {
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

  app.get('/api/environment', (_req, res) => {
    try {
      return res.json(store.describeUser());
    } catch (error) {
      return respondWithError(res, error, 'Failed to read environment variables');
    }
  });

  app.put('/api/environment', async (req, res) => {
    try {
      const patch = parseUserPatch(req.body);
      const touchesClaude = Boolean(patch.variables && Object.hasOwn(patch.variables, 'CLAUDE_CONFIG_DIR'));
      const before = touchesClaude ? readClaudeConfigDir?.() : undefined;
      const result = await store.updateUser(patch);
      if (touchesClaude && readClaudeConfigDir?.() !== before) onClaudeConfigChanged?.();
      return res.json(result);
    } catch (error) {
      return respondWithError(res, error, 'Failed to save environment variables');
    }
  });

  app.get('/api/environment/claude-sign-in', (req, res) => {
    try {
      const { home } = req.query;
      if (!openCodeSharesFilesystem()) return res.json({ command: null });
      if (isString(home)) return res.json(claudeSignIn(home));
      return res.json(isManagedOpenCode() ? claudeSignIn(readClaudeConfigDir?.() || null) : { command: null });
    } catch (error) {
      return respondWithError(res, error, 'Failed to read the Claude sign-in command');
    }
  });

  app.get('/api/environment/projects/:projectId', (req, res) => {
    const projectId = requireProjectId(req, res);
    if (!projectId) return undefined;
    try {
      return res.json(projectView(projectId));
    } catch (error) {
      return respondWithError(res, error, 'Failed to read project environment');
    }
  });

  app.put('/api/environment/projects/:projectId', async (req, res) => {
    const projectId = requireProjectId(req, res);
    if (!projectId) return undefined;
    try {
      const patch = parseProjectPatch(req.body);
      await store.updateProject(projectId, patch);
      if (patch.variables !== undefined || patch.command !== undefined) runtime.invalidateProject(projectId);
      return res.json(projectView(projectId));
    } catch (error) {
      return respondWithError(res, error, 'Failed to save project environment');
    }
  });

  app.post('/api/environment/projects/:projectId/reload', async (req, res) => {
    const projectId = requireProjectId(req, res);
    if (!projectId) return undefined;
    try {
      const project = (await listProjects()).find((entry) => entry.id === projectId);
      if (!project) return res.status(404).json({ error: 'Project not found' });
      await runtime.reloadProject(projectId, project.path);
      return res.json(projectView(projectId));
    } catch (error) {
      return respondWithError(res, error, 'Failed to run the environment command');
    }
  });
};

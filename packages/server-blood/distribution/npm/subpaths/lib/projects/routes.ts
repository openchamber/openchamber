import { z } from 'zod';
import { hasProperties, isRecord } from '../shared/guards.js';
import type { Response } from '../shared/http-contracts.js';
import { createProjectIdFromPath } from './project-id.js';
import { actionPlatformOf, isProjectSetupValidationError } from './project-setup.js';
import type * as API from '../../../contracts/lib/projects/routes.js';
export type * from '../../../contracts/lib/projects/routes.js';

const request = z.object({ path: z.string().trim().catch(''), create: z.boolean().catch(false) });
export const registerProjectDirectoryRoutes: typeof API.registerProjectDirectoryRoutes = (app, {
  validateDirectoryPath, fsPromises, persistSettings, sanitizeProjects, readSettingsFromDisk,
}) => {
  app.post('/api/openchamber/directory', async (req, res) => {
    try {
      const data = request.safeParse(req.body).data;
      if (!data?.path) return res.status(400).json({ error: 'Path is required' });
      let checked = await validateDirectoryPath(data.path);
      if (!checked.ok && data.create && checked.reason === 'not-found' && checked.requestedDirectory) {
        await fsPromises.mkdir(checked.requestedDirectory, { recursive: true });
        checked = await validateDirectoryPath(data.path);
      }
      if (!checked.ok) return res.status(400).json({ error: checked.error });
      const path = checked.directory;
      const previous = sanitizeProjects((await readSettingsFromDisk()).projects) ?? [];
      const match = previous.find(item => item.path === path);
      const id = match ? match.id : createProjectIdFromPath(path);
      const projects = match ? previous : [...previous, { id, path, addedAt: Date.now(), lastOpenedAt: Date.now() }];
      const settings = await persistSettings({ projects, activeProjectId: id, lastDirectory: path });
      return res.json({ success: true, restarted: false, path, settings });
    } catch (error) {
      console.error('Failed to update project directory:', error);
      if (!hasProperties(error)) throw new TypeError(`Cannot read properties of ${error} (reading 'message')`);
      return res.status(500).json({ error: error.message || 'Failed to update working directory' });
    }
  });
};
function failure<T>(res: Response, cause: T, fallback: string) {
  const message = cause instanceof Error ? cause.message : fallback;
  return res.status(isProjectSetupValidationError(cause) ? 400 : 500).json({ error: message || fallback });
}
export const registerProjectSetupRoutes: typeof API.registerProjectSetupRoutes = (app, { projectConfigRuntime: config }) => {
  const route = '/api/projects/:projectId/config';
  app.get(route, async (req, res) => {
    try {
      const setup = await config.readProjectSetup(req.params.projectId);
      return res.json({ ...setup, platform: actionPlatformOf(process.platform) ?? null });
    } catch (error) { return failure(res, error, 'Failed to read project config'); }
  });
  for (const shared of [true, false]) {
    app.put(shared ? `${route}/shared` : route, async (req, res) => {
      if (!isRecord(req.body)) return res.status(400).json({ error: 'Body must be an object' });
      try {
        const id = req.params.projectId;
        const result = shared ? await config.updateSharedProjectSetup(id, req.body) : await config.updateProjectSetup(id, req.body);
        return res.json(result);
      } catch (error) {
        return failure(res, error, shared ? 'Failed to save the shared project config' : 'Failed to save project config');
      }
    });
  }
};

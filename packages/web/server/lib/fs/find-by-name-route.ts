import type { StartGit } from '../git-process/index.js';
import { isString } from '../shared/guards.js';
import type { Application } from '../shared/http-contracts.js';
import { parseFileNameQuery } from './relative-path-query.js';
import type { FsRouteDependencies } from './routes.js';
import { createWorkspaceFileNameIndex } from './workspace-file-names.js';

type FindByNameDependencies = Pick<FsRouteDependencies, 'resolveGitBinaryForSpawn' | 'resolveProjectDirectory'> & { startGit: StartGit };

export function registerFindByNameRoute(app: Application, { startGit, resolveGitBinaryForSpawn, resolveProjectDirectory }: FindByNameDependencies) {
  const workspaceFileNames = createWorkspaceFileNameIndex({ spawn: startGit, resolveGitBinary: resolveGitBinaryForSpawn });
  app.get('/api/fs/find-by-name', async (req, res) => {
    const raw = isString(req.query.name) ? req.query.name : '';
    const name = parseFileNameQuery(raw);
    if (!name) return res.status(400).json({ error: 'A plain file name or a relative path suffix is required' });
    const project = await resolveProjectDirectory(req);
    if (!project.directory) {
      return res.status(400).json({ error: project.error || 'Active workspace is required' });
    }
    const paths = await (req.query.live === 'true' ? workspaceFileNames.findLive : workspaceFileNames.find)(project.directory, name);
    if (!paths) return res.status(500).json({ error: 'Could not list the workspace files' });
    return res.json({ paths });
  });
}

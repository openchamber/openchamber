import { mount, problem, text } from '../../fs-boundary.js';
import { parseFileNameQuery } from './relative-path-query.js';
import { createWorkspaceFileNameIndex } from './workspace-file-names.js';
import type * as contract from '../../../contracts/lib/fs/find-by-name-route.js';

export const registerFindByNameRoute: typeof contract.registerFindByNameRoute = (app, deps) => {
  const index = createWorkspaceFileNameIndex({ spawn: deps.startGit, resolveGitBinary: deps.resolveGitBinaryForSpawn });
  const { resolveProjectDirectory } = deps;
  mount(app, {
    async 'find-by-name'(req, res) {
      const name = parseFileNameQuery(text(req.query.name));
      if (!name) return problem(res, 400, 'A plain file name or a relative path suffix is required');
      const project = await resolveProjectDirectory(req);
      if (!project.directory) return problem(res, 400, project.error || 'Active workspace is required');
      const find = req.query.live === 'true' ? index.findLive : index.find;
      const paths = await find(project.directory, name);
      return paths ? res.json({ paths }) : problem(res, 500, 'Could not list the workspace files');
    },
  });
};

import { hasProperties, isRecord, isString } from '../shared/guards.js';
import { createMagicPromptOwnerResolver, createMagicPromptRuntime, createProjectMagicPromptRuntime } from './runtime.js';
import { createMagicPromptService, type MagicPromptRequest } from './service.js';
import type { Request, Response } from '../../../contracts/lib/shared/http-contracts.js';
import type * as API from '../../../contracts/lib/magic-prompts/routes.js';

type Query = Record<string, MagicPromptRequest['projectId'][number] | undefined>;
export const registerMagicPromptRoutes: typeof API.registerMagicPromptRoutes = (app, options) => {
  const { fsPromises, path, openchamberDataDir, projectConfigRuntime, readSettingsFromDisk, sanitizeProjects, resolvePrimaryWorktreeRoot, resolveWorktreeTopLevel } = options;
  const listProjects = async () => sanitizeProjects((await readSettingsFromDisk())?.projects) || [];
  const service = createMagicPromptService({
    path, listProjects, projectRuntime: createProjectMagicPromptRuntime({ projectConfigRuntime }),
    runtime: options.runtime ?? createMagicPromptRuntime({ fsPromises, path, filePath: path.join(openchamberDataDir, 'magic-prompts.json') }),
    ownerOfDirectory: createMagicPromptOwnerResolver({
      path, listProjects, resolvePrimaryWorktreeRoot, resolveWorktreeTopLevel, realpath: value => fsPromises.realpath(value),
    }),
  });
  const answer = (method: MagicPromptRequest['method']) => async (req: Request<unknown, { id: string }, Query>, res: Response) => {
    const { body, query } = req;
    const values = (name: string) => { const value = query?.[name]; return value === undefined ? [] : [value]; };
    const text = hasProperties(body) && isString(body.text) ? body.text : null;
    const result = await service.handle({
      method, id: req.params.id ?? null, projectId: values('projectId'), scope: values('scope'), sessionDirectory: values('sessionDirectory'),
      text, bodyNamesSelector: isRecord(body) && ('scope' in body || 'projectId' in body),
    });
    return res.status(result.status).json(result.body);
  };
  app.get('/api/magic-prompts', answer('GET'));
  app.put('/api/magic-prompts/:id', answer('PUT'));
  app.delete('/api/magic-prompts/:id', answer('DELETE'));
  app.delete('/api/magic-prompts', answer('DELETE'));
  return { overridesForDirectory: service.overridesForDirectory };
};

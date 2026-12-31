import type { registerProjectIdentityRoutes as Register } from '../../../contracts/lib/project-identity/routes.js';

export const registerProjectIdentityRoutes: typeof Register = (app, { projectIdentityRuntime: runtime }) => {
  app.get('/api/projects/:projectId/identity', (request, response) => {
    const projectId = request.params.projectId ?? '';
    const identity = runtime.identityOf(projectId);
    const matches = identity ? runtime.projectIdsWithIdentity(identity.id) : [];
    return response.json({ projectId, identity, sharedWith: matches.filter(id => id !== projectId) });
  });
};

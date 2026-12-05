import type { Application } from '../shared/http-contracts.js';
import type { ProjectIdentityRuntime } from './runtime.js';

export const registerProjectIdentityRoutes = (app: Application, { projectIdentityRuntime }: {
  projectIdentityRuntime: Pick<ProjectIdentityRuntime, 'identityOf' | 'projectIdsWithIdentity'>;
}) => {
  app.get('/api/projects/:projectId/identity', (req, res) => {
    const projectId = req.params.projectId ?? '';
    const identity = projectIdentityRuntime.identityOf(projectId);
    const sharedWith = identity ? projectIdentityRuntime.projectIdsWithIdentity(identity.id).filter((id) => id !== projectId) : [];
    return res.json({ projectId, identity, sharedWith });
  });
};

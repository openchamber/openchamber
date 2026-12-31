import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/opencode/catalog-git-identities.js';

type Read = Parameters<typeof API.listGitIdentitiesForResponse>[0];
const project = binding<(profiles: ReturnType<Read>, catalog: boolean) => ReturnType<typeof API.listGitIdentitiesForResponse>>('core.catalogIdentities');
export const listGitIdentitiesForResponse: typeof API.listGitIdentitiesForResponse = read => {
  try { return project(read(), false); } catch { return []; }
};
export const registerCatalogIdentityRoute: typeof API.registerCatalogIdentityRoute = (app, read) => {
  app.get('/api/config/skills/catalog/identities', (_req, res) => {
    try { return res.json(project(read(), true)); } catch { return res.sendStatus(500); }
  });
};

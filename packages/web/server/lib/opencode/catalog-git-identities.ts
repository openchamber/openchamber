import type { StoredGitIdentityProfile } from '../git/identity-storage.js';
import type { Application } from '../shared/http-contracts.js';
import { isString } from '../shared/guards.js';

type ReadProfiles = () => StoredGitIdentityProfile[];

export const listGitIdentitiesForResponse = (getProfiles: ReadProfiles) => {
  try {
    const profiles = getProfiles();
    return profiles.map((p) => ({ id: p.id, name: p.name }));
  } catch {
    return [];
  }
};

export function registerCatalogIdentityRoute(app: Application, getProfiles: ReadProfiles) {
  app.get('/api/config/skills/catalog/identities', (_req, res) => {
    try {
      const profiles = getProfiles().filter((profile) => (profile.transport === 'account' && profile.account)
        || (profile.transport === 'ssh' && profile.sshCredentialId));
      return res.json(profiles.map(({ id, name, transport }) => ({ id, name: isString(name) ? name : id, transport })));
    } catch {
      return res.sendStatus(500);
    }
  });
}

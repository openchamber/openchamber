import type { StoredGitIdentityProfile } from '../git/identity-storage.js';
import type { Application } from '../shared/http-contracts.js';
type ReadProfiles = () => StoredGitIdentityProfile[];
export declare const listGitIdentitiesForResponse: (getProfiles: ReadProfiles) => {
    id: string;
    name: unknown;
}[];
export declare function registerCatalogIdentityRoute(app: Application, getProfiles: ReadProfiles): void;
export {};

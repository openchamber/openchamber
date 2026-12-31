import type { JsonObject } from '../shared/json-values.js';
import type { createGiteaClient } from './client.js';
import type { CandidateOptions, CandidatePage } from './references-across.js';
type Repository = {
    owner: string;
    name: string;
};
type NetworkRepo = {
    raw: JsonObject & {
        id: number;
    };
    project: Repository & {
        url: string;
    };
};
interface ReferenceCandidateDeps {
    client: Pick<ReturnType<typeof createGiteaClient>, 'get' | 'page'>;
    network(directory: string, selector: null, remote: string): Promise<{
        primary: NetworkRepo;
        targets: [NetworkRepo, ...NetworkRepo[]];
    }>;
    readCurrentLogin(): Promise<string>;
    repoPath(repo: Repository): string;
    malformed(): Error;
}
export declare const createReferenceCandidates: ({ client, network, readCurrentLogin, repoPath, malformed }: ReferenceCandidateDeps) => {
    listReferenceCandidates(directory: string, options: CandidateOptions): Promise<CandidatePage>;
    readPullDetail(repo: Repository, number: number): Promise<JsonObject>;
};
export {};

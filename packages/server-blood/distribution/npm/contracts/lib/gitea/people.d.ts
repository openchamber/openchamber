import type { JsonValue } from '../shared/json-values.js';
import type { GiteaIdentity, GiteaUser } from './mappers.js';
type Repo = {
    owner: string;
    name: string;
};
type MapUser = (value: JsonValue | undefined, identity: GiteaIdentity) => GiteaUser | null;
interface PeopleReaderDeps {
    network(directory: string, selector: Repo | null | undefined, remote: string | null | undefined): Promise<{
        target: {
            project: Repo;
        };
    }>;
    repoUsers(repo: Repo, kind?: 'collaborators' | 'assignees'): Promise<JsonValue[]>;
    mapUser: MapUser;
    identity: GiteaIdentity;
}
export declare const createPeopleReader: ({ network, repoUsers, mapUser, identity }: PeopleReaderDeps) => {
    listReviewerCandidates(directory: string, selector: Repo | null | undefined, remote: string | null | undefined, { role }?: {
        role?: 'assignee' | 'reviewer';
    }): Promise<({
        id: string;
        login: string;
        avatarUrl: string;
    } | {
        avatarUrl?: undefined;
        id: string;
        login: string;
    })[]>;
};
export {};

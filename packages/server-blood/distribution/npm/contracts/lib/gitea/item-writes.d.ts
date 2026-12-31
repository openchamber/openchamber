import type { JsonObject, JsonValue } from '../shared/json-values.js';
import type { createGiteaClient } from './client.js';
import type { GiteaProject } from './mappers.js';
type Client = Pick<ReturnType<typeof createGiteaClient>, 'get' | 'patch' | 'post'>;
type Repo = Pick<GiteaProject, 'owner' | 'name'>;
type ProviderRepo = Repo & {
    repoId: number;
};
type ExistingTarget = ProviderRepo & {
    number: number;
};
type Coordinates = {
    number?: number | undefined;
    head?: string | undefined;
    base?: string | undefined;
    headSha?: string | undefined;
};
type Outcome = {
    state: string;
    result?: object;
};
interface ItemWriteDeps {
    client: Client;
    targetRepo(repo: ProviderRepo): Repo;
    repoPath(repo: Repo): string;
    providerLabel: string;
    requireIssue(raw: JsonValue | undefined, project: GiteaProject): {
        number: number;
        assignees?: Array<{
            username: string;
        }>;
    };
    projectOfTarget(target: ProviderRepo): GiteaProject;
    malformed(message: string): Error;
    repoUsers(repo: Repo, kind?: 'collaborators' | 'assignees'): Promise<JsonValue[]>;
    requirePull(raw: JsonValue | undefined, project: GiteaProject): {
        number: number;
        base: string;
        headSha?: string;
    };
    requireExpected(expected: Coordinates, actual: Coordinates, options?: {
        beforeWrite?: boolean;
    }): void;
    readTargetPull(target: ExistingTarget): Promise<JsonObject>;
}
type BranchFlags = {
    branchWriteAccess?: boolean;
};
export declare const giteaBranchFlags: (repo: JsonObject) => BranchFlags;
export declare const giteaItemWrites: (deps: ItemWriteDeps) => {
    setIssueAssignees({ providerTarget, assignees }: {
        providerTarget: ExistingTarget;
        assignees: string[];
    }): Promise<{}>;
    reconcileIssueAssignees(providerTarget: ExistingTarget, assignees: string[]): Promise<Outcome>;
    setChangeRequestBase({ providerTarget, base, expectedTarget }: {
        providerTarget: ExistingTarget;
        base: string;
        expectedTarget: Coordinates;
    }): Promise<{}>;
    reconcileChangeRequestBase(providerTarget: ExistingTarget, base: string): Promise<Outcome>;
    updateChangeRequestBranch({ providerTarget, expectedHeadSha, expectedTarget }: {
        providerTarget: ExistingTarget;
        expectedHeadSha: string;
        expectedTarget: Coordinates;
    }): Promise<{}>;
    reconcileChangeRequestBranch(providerTarget: ExistingTarget, _expectedHeadSha: string): Promise<Outcome>;
};
export {};

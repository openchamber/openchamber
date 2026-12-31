import type { SourceControlJson, SourceControlJsonObject, SourceControlMutationTarget } from '@openchamber/sdk';
import type { Octokit } from './contracts.js';
import type { GitHubMutationInput } from './mutations.js';
type Project = Pick<SourceControlMutationTarget['project'], 'owner' | 'name'>;
type DigestOf = <Fields extends {
    target: SourceControlMutationTarget;
}>(fields: Fields) => string;
type NameList = (value: SourceControlJson | undefined, name: string, limit: number) => string[];
type Rejected = <Result>(operation: () => Promise<Result>) => Promise<Result>;
export interface LabelChange {
    add: string[];
    remove: string[];
}
export declare const normalizeLabels: (body: SourceControlJsonObject, limit: number, digestOf: DigestOf, nameList: NameList, mutationError: (message: string) => Error) => {
    input: {
        labels: string[];
        addLabels?: undefined;
        removeLabels?: undefined;
    };
    digest: (target: SourceControlMutationTarget) => string;
} | {
    input: {
        labels?: undefined;
        addLabels: string[];
        removeLabels: string[];
    };
    digest: (target: SourceControlMutationTarget) => string;
};
export declare const labelChangeOf: (input: GitHubMutationInput) => LabelChange;
export declare const changeFromSet: (current: string[], labels: string[]) => LabelChange;
export declare const labelsMatch: (names: string[], input: GitHubMutationInput, sameNames: (left: string[], right: string[]) => boolean) => boolean;
export declare const issueLabelNames: (octokit: Octokit, project: Project, number: number) => Promise<string[] | null>;
export declare const writeIssueLabels: (octokit: Octokit, project: Project, number: number, input: GitHubMutationInput, rejected: Rejected) => Promise<{}>;
export {};

import type { GerritJson } from './contracts.js';
import type { GerritChange, GerritChangeState, GerritComment, GerritFile, GerritIdentity, GerritLiveSummary, GerritProject, GerritRevision, GerritReviewerState, GerritSubmitRequirement, GerritUser, GerritVoteLabel } from './contracts.js';
type Input = GerritJson | undefined;
export declare function gerritTimestamp(value: Input): string | null;
export declare const patchsetRef: (number: number, patchset: number) => string;
export declare const changePath: (project: string, number: number) => string;
export declare function mapGerritUser(value: Input, identity: GerritIdentity): GerritUser | null;
export declare function mapGerritProject(name: string, identity: GerritIdentity, { defaultBranch, remoteName }?: {
    defaultBranch?: string | null;
    remoteName?: string;
}): GerritProject | null;
export declare const changeState: (status: Input) => GerritChangeState | null;
export declare function mapGerritChange(raw: Input, identity: GerritIdentity, project: GerritProject): GerritChange | null;
export declare function mapGerritReviewerStates(raw: Input, identity: GerritIdentity): GerritReviewerState[] | undefined;
export declare function mapGerritVoteLabels(raw: Input, identity: GerritIdentity): GerritVoteLabel[];
export declare function mapGerritSubmitRequirements(raw: Input): GerritSubmitRequirement[];
export declare function mapGerritRevisions(raw: Input, identity: GerritIdentity): GerritRevision[];
export declare function mapGerritMessage(value: Input, identity: GerritIdentity, url: string): GerritComment | null;
export declare function mapGerritInlineComment(path: string, value: Input, identity: GerritIdentity, url: string): GerritComment | null;
export declare function mapGerritFiles(files: Input): (Omit<GerritFile, "additions" | "changes" | "deletions"> & {
    additions: number;
    deletions: number;
    changes: number;
})[] | null;
export declare function diffOfPatch(patch: string): string;
export declare function splitUnifiedDiff(diff: string): Map<string, string>;
export declare function mapGerritRelatedStack(related: Input, { origin, project, base }: {
    origin: string;
    project: string;
    base: string;
}): {
    number: null;
    base: string;
    layers: {
        number: number;
        title: string;
        url: string;
        state: GerritChangeState;
        draft: boolean;
        head: string;
    }[];
} | null;
export declare function liveChangeSummary(ref: {
    owner: string;
    repo: string;
}, raw: Input): GerritLiveSummary | null;
export {};

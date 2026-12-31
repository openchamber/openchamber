import { isAncestorOfHead, isPatchEquivalentOfHead } from '../git/index.js';
import type { Octokit, DiscoveryPull as Pull, StatusInput, FoundPull, FindBranchPrInput } from './contracts.js';
export declare const invalidateRepoPullsCache: (owner: string, repo: string, octokitOrCacheIdentity?: Octokit | string | null) => void;
declare const isHistoricalPrOfCheckout: (directory: string, pr: Pick<Pull, 'head'>, { isAncestor, isPatchEquivalent, }?: {
    isAncestor?: typeof isAncestorOfHead | undefined;
    isPatchEquivalent?: typeof isPatchEquivalentOfHead | undefined;
}) => Promise<boolean>;
export { isHistoricalPrOfCheckout };
declare const findBranchPrCandidates: ({ octokit, target, branch, sourceCandidates, force, coverage, includeHistory }: FindBranchPrInput) => Promise<{
    open: any;
    historical: null;
} | {
    open: null;
    historical: any;
}>;
export { findBranchPrCandidates };
export declare function resolveGitHubPrStatus({ octokit, directory, branch, remoteName, sourceRemoteName, force, requestHost }: StatusInput): Promise<FoundPull | {
    repo: null;
    pr: null;
    defaultBranch: null;
    resolvedRemoteName: null;
}>;

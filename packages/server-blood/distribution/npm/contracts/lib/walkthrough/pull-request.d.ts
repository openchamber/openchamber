import type { Json, ProviderReadContext } from '../source-control/provider-contract.js';
import type { WalkthroughSource } from './contracts.js';
export declare const supportsChangeRequestPatch: (provider: string) => boolean;
export declare const supportsChangeRequestRevisions: (provider: string) => boolean;
export interface ChangeRequestReadInput {
    context: ProviderReadContext | undefined;
    number: number;
    sourceRepo: Extract<WalkthroughSource, {
        kind: 'pr';
    }>['sourceRepo'] | null;
    revision?: string;
}
export interface ChangeRequestFileInput extends ChangeRequestReadInput {
    path: string;
    previousPath: string | undefined;
    status: string;
    binary: true | undefined;
}
export interface PullRequestReadOptions {
    allowEmpty?: boolean | undefined;
    sourceRepo?: ChangeRequestReadInput['sourceRepo'];
    revision?: string | undefined;
    readChangeRequestPatch?: ((input: ChangeRequestReadInput) => Promise<Json>) | undefined;
}
export interface PullRequestFileReadOptions extends Omit<PullRequestReadOptions, 'allowEmpty' | 'readChangeRequestPatch'> {
    path: string;
    previousPath?: string | undefined;
    status: string;
    binary?: boolean | undefined;
    readChangeRequestFile?: ((input: ChangeRequestFileInput) => Promise<Json>) | undefined;
}
export declare function getPullRequestDiff(_directory: string, number: number, readContext: ProviderReadContext | undefined, { allowEmpty, sourceRepo, revision, readChangeRequestPatch, }?: PullRequestReadOptions): Promise<{
    patch: Json | undefined;
    meta: Json | undefined;
}>;
export declare function getPullRequestFileContents(_directory: string, number: number, readContext: ProviderReadContext | undefined, { path, previousPath, status, sourceRepo, revision, binary, readChangeRequestFile, }: PullRequestFileReadOptions): Promise<Json>;

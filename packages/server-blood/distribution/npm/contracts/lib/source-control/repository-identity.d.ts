import fs from 'node:fs/promises';
import { getRepositoryRemoteUrls, resolveRepositoryGitPaths } from '../git/service.js';
import { readEffectiveGitTransportRevision } from '../git/transport-config.js';
import type { PlannedRemote } from '../git/service-contracts.js';
import type { RepositoryResolution } from './binding-service-contracts.js';
export interface RepositoryIdResolverOptions {
    fsImpl?: typeof fs;
    resolveGitPaths?: typeof resolveRepositoryGitPaths;
}
export interface RepositoryIdentityResolverOptions extends RepositoryIdResolverOptions {
    getRepositoryRemotes?: typeof getRepositoryRemoteUrls;
}
export interface PrivateRepositoryIdentityResolverOptions extends RepositoryIdentityResolverOptions {
    getTransportRevision?: typeof readEffectiveGitTransportRevision;
}
export type RepositoryIdResolution = {
    supported: false;
    reason: string;
} | {
    supported: true;
    bare: boolean;
    repositoryId: string;
    gitDirectory: string;
};
export declare function createRepositoryIdResolver({ fsImpl, resolveGitPaths, }?: RepositoryIdResolverOptions): (directory: string) => Promise<RepositoryIdResolution>;
export declare const resolveRepositoryId: (directory: string) => Promise<RepositoryIdResolution>;
export declare function createPrivateRepositoryIdentityResolver({ fsImpl, resolveGitPaths, getRepositoryRemotes, getTransportRevision, }?: PrivateRepositoryIdentityResolverOptions): (directory: string) => Promise<RepositoryResolution>;
export declare const resolveRepositoryIdentity: (directory: string, plannedRemote?: PlannedRemote) => Promise<RepositoryResolution>;
export declare const resolvePrivateRepositoryIdentity: (directory: string) => Promise<RepositoryResolution>;

import { type RepositoryRemote } from '../projects/repository-identity.js';
export declare const satelliteRemoteOf: (remotes: readonly RepositoryRemote[]) => RepositoryRemote | undefined;
export declare function parseSatelliteUrl(value: string, allowHttp?: boolean): {
    cloneUrl: string;
    identity: string;
} | null;

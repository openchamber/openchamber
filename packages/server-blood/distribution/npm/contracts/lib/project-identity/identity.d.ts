export type ProjectIdentity = {
    kind: 'git';
    id: string;
    remote: {
        name: string;
        url: string;
    };
    subpath: string;
    upstream?: string | undefined;
} | {
    kind: 'path';
    id: string;
};
export declare const isGitIdentityId: (value: string) => boolean;
export declare const gitIdentityIdOf: (remoteUrl: string, subpath: string) => string;
export declare const identityRemoteNameOf: (names: string[]) => string;

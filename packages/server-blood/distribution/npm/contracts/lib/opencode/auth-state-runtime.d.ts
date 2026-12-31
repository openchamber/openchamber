export interface OpenCodeAuthStateDependencies {
    crypto: Pick<typeof import('node:crypto'), 'randomBytes'>;
    process: Pick<NodeJS.Process, 'env'>;
    getAuthPassword: () => string | null;
    setAuthPassword: (password: string | null) => void;
    getAuthSource: () => string | null;
    setAuthSource: (source: string | null) => void;
    getUserProvidedPassword: () => string | null;
    syncToHmrState: () => void;
}
export declare const createOpenCodeAuthStateRuntime: (dependencies: OpenCodeAuthStateDependencies) => {
    setOpenCodeAuthState: (password: string, source: string) => string | null;
    getOpenCodeAuthHeaders: () => {
        Authorization?: undefined;
    } | {
        Authorization: string;
    };
    isOpenCodeConnectionSecure: () => boolean;
    ensureLocalOpenCodeServerPassword: ({ rotateManaged }?: {
        rotateManaged?: boolean;
    }) => Promise<string | null>;
};

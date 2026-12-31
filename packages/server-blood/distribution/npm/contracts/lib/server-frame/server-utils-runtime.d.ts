import type { OpenCodeProxyDependencies } from '../opencode/proxy.js';
import type { Application } from '../shared/http-contracts.js';
interface ServerUtilsDependencies extends Pick<OpenCodeProxyDependencies, 'getRuntime' | 'getOpenCodeAuthHeaders' | 'buildOpenCodeUrl' | 'getArchivedSessions' | 'getUnreadBaseline' | 'hiddenSessions' | 'getStoredSessionState' | 'machineAwareHostLimit' | 'chatReplies' | 'openCodeTrust' | 'mcpOAuthSignIn' | 'registerAccountActivation' | 'chatsRoot' | 'getSessionDirectoryCanonicalizer'> {
    fs: NonNullable<OpenCodeProxyDependencies['fs']> & Pick<typeof import('node:fs'), 'existsSync'>;
    os: Pick<typeof import('node:os'), 'homedir'>;
    path: Pick<typeof import('node:path'), 'join' | 'delimiter'>;
    process: Pick<NodeJS.Process, 'platform' | 'env'>;
    openCodeReadyGraceMs: number;
    longRequestTimeoutMs: number;
    getUpstreamStallTimeoutMs: NonNullable<OpenCodeProxyDependencies['getSseUpstreamStallTimeoutMs']>;
    getUiNotificationClients: () => ReadonlySet<import('node:http').ServerResponse>;
    getOpenCodePort: () => number | null;
    setOpenCodePortState: (port: number) => void;
    syncToHmrState: () => void;
    markOpenCodeNotReady: () => void;
    setOpenCodeNotReadySince: (at: number) => void;
    clearLastOpenCodeError: () => void;
    getLoginShellPath: () => string | null;
    getMergeSpaceSessionList?: (() => NonNullable<OpenCodeProxyDependencies['mergeSpaceSessionList']> | null) | null;
    getSpaceEventHub?: (() => NonNullable<OpenCodeProxyDependencies['spaceEventHub']> | null) | null;
    readWorktreeBootstrapStatus: NonNullable<OpenCodeProxyDependencies['readWorktreeBootstrapStatus']>;
}
export declare const createServerUtilsRuntime: (dependencies: ServerUtilsDependencies) => {
    setOpenCodePort: (port: number) => void;
    waitForOpenCodePort: (timeoutMs?: number) => Promise<number | null>;
    buildAugmentedPath: () => string;
    buildManagedOpenCodePath: () => string;
    setupProxy: (app: Application) => void;
};
export {};

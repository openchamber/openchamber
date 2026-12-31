import type { FailoverModel, LimitReport } from './policy.js';
import type { Application, ExpressFactory, Request } from '../shared/http-contracts.js';
export type LimitFailoverAnnouncement = {
    kind: 'account';
    sessionId: string;
    providerId: string;
    fromAccount: string | null;
    toAccount: string;
    borrowed: boolean;
} | {
    kind: 'model';
    sessionId: string;
    providerId: string;
    modelId: string;
    toProviderId: string;
    toModelId: string;
};
export type LimitFailoverDecision = {
    action: 'none';
    exhausted?: true;
} | {
    action: 'retry';
} | {
    action: 'use-credential';
    credentialID: string;
    resetAt: number;
    ticket: string;
} | {
    action: 'switch-model';
    model: FailoverModel;
    ticket: string;
};
export interface LimitFailoverDependencies {
    fsPromises: typeof import('node:fs/promises');
    path: typeof import('node:path');
    instanceDir: string;
    readSettings: () => Promise<StoredFailoverSettings | null>;
    authorizeRequest: (req: Request) => boolean;
    broadcastUiEvent?: (event: {
        type: 'openchamber:limit-failover';
        properties: LimitFailoverAnnouncement;
    }) => void;
    now?: () => number;
}
export interface StoredFailoverSettings {
    accountSwitchProviders?: unknown;
    fallbackModel?: unknown;
    fallbackVariant?: unknown;
}
export declare const LIMIT_FAILOVER_PLUGIN_HELPERS: string;
export declare const createLimitFailoverSetupCode: ({ callbackExpr }: {
    callbackExpr: string;
}) => string;
export declare const createLimitFailoverRuntime: ({ fsPromises, path, instanceDir, readSettings, authorizeRequest, broadcastUiEvent, now, }: LimitFailoverDependencies) => {
    pluginDirectory: string;
    materializePlugin: (targetDir?: string) => Promise<string>;
    decide: (report: LimitReport) => Promise<LimitFailoverDecision>;
    settle: (ticketID: string, applied: boolean, borrowed?: boolean) => boolean;
    withAccountWrite: <Result>(run: () => Promise<Result>) => Promise<Result>;
    noteAccountSwitch: (credentialID: string) => void;
    registerRoutes: (app: Application, express: Pick<ExpressFactory, 'json'>) => void;
};

import type { Application, ExpressFactory, NextFunction, Request, RequestHandler, Response } from '../shared/http-contracts.js';
import type { DiagnosticJournal, OpenCodeLoad } from '../diagnostics/contracts.js';
import type { AuthContext, createUiAuth } from '../ui-auth/ui-auth.js';
import type { createTunnelAuth } from '../tunnels/tunnel-auth.js';
import type { createRemoteClientAuthRuntime } from '../client-auth/remote-clients.js';
import { type createClientPairingRuntime } from '../client-auth/pairing.js';
import type { VerifyAccountGrant } from '../client-auth/account-grant.js';
import type { ClientRevoker } from '../client-auth/client-revoker.js';
import type { RelayPairingCandidate } from '../relay/service.js';
import type { TunnelRoutesDependencies } from '../tunnels/routes.js';
import type { createClientPushAccess } from '../notifications/client-push-access.js';
import type { createOpenCodeLifecycleRuntime } from '../opencode/lifecycle.js';
import type { OpenCodeCapabilitySnapshot } from '../opencode/server-capabilities.js';
type UiAuthController = ReturnType<typeof createUiAuth>;
type TunnelAuthController = ReturnType<typeof createTunnelAuth>;
type ManagementAuthContext = Pick<AuthContext, 'type' | 'client' | 'clientId'>;
export interface RequestAuthorizationDependencies {
    tunnelAuthController: TunnelAuthController | null;
    uiAuthController: UiAuthController | null;
}
export interface ServerStatusDependencies {
    process: NodeJS.Process;
    openchamberVersion: string;
    runtimeName: string;
    serverStartedAt: string;
    containerInstanceId?: string | undefined;
    gracefulShutdown: (options: {
        exitProcess: boolean;
    }) => Promise<void>;
    getHealthSnapshot: () => OpenCodeCapabilitySnapshot;
    readConversationRewindSupport?: () => Promise<boolean | undefined>;
    getServerPort?: () => number | null;
    getTunnelUrl?: () => string | null;
    getServerId?: () => Promise<string | null>;
    tunnelAuthController?: TunnelAuthController | null;
    uiAuthController?: UiAuthController | null;
    readOpenCodeLoad?: (() => Promise<OpenCodeLoad>) | null;
}
export interface DirectPairingCandidate {
    type: 'lan' | 'tunnel';
    url: string;
    priority: number;
}
export interface AuthAndAccessDependencies {
    express: ExpressFactory;
    tunnelAuthController: TunnelAuthController;
    uiAuthController: UiAuthController;
    remoteClientAuthRuntime: ReturnType<typeof createRemoteClientAuthRuntime>;
    clientPairingRuntime: ReturnType<typeof createClientPairingRuntime>;
    readSettingsFromDiskMigrated: TunnelRoutesDependencies['readSettingsFromDiskMigrated'];
    normalizeTunnelSessionTtlMs: TunnelRoutesDependencies['normalizeTunnelSessionTtlMs'];
    getRelayPairingCandidate?: (options: {
        ensureEnabled: boolean;
    }) => RelayPairingCandidate | null | Promise<RelayPairingCandidate | null>;
    reconcileRelay?: () => Promise<void>;
    removeClientPushDevices?: ReturnType<typeof createClientPushAccess>['removeDevicesOfClients'];
    clientRevoker?: ClientRevoker;
    verifyAccountGrant?: VerifyAccountGrant;
    getPairingTransports?: (req: Request) => {
        local: string | null;
        lan: string | null;
        relayAvailable: boolean;
    };
    getDirectCandidateUrls?: (req: Request) => string[];
    getServerId?: () => Promise<string | null>;
    getServerLabel?: () => string;
    refusesClientKind?: (kind: string) => boolean;
}
export interface SettingsUtilityDependencies {
    refreshOpenCodeAfterConfigChange: ReturnType<typeof createOpenCodeLifecycleRuntime>['refreshOpenCodeAfterConfigChange'];
    clientReloadDelayMs: number;
}
export declare const registerHttpResponseDiagnostics: (app: Application, journal?: DiagnosticJournal) => void;
export declare const isRequestAuthorized: (req: Request, res: Response, { tunnelAuthController, uiAuthController }: RequestAuthorizationDependencies) => Promise<boolean>;
export declare const registerServerStatusRoutes: (app: Application, dependencies: ServerStatusDependencies) => void;
export declare const registerAuthAndAccessRoutes: (app: Application, dependencies: AuthAndAccessDependencies) => {
    requireApiAuth: RequestHandler;
    runWithClientManagementAuth: (req: Request, res: Response, next: NextFunction, handler: (context: ManagementAuthContext) => Promise<void | Response>) => Promise<void>;
};
export declare const registerSettingsUtilityRoutes: (app: Application, dependencies: SettingsUtilityDependencies) => void;
export { registerCommonRequestMiddleware, type CommonRequestDependencies } from './common-request-middleware.js';

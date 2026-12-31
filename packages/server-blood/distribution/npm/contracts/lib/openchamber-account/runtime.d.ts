import { type DeviceInfo } from './api-client.js';
import { type AccountStore } from './store.js';
import { type AccountReconcile, type HostEndpoints, type RelayIdentity } from './machine.js';
export declare const REVALIDATE_INTERVAL_MS: number;
export type PublicAccount = {
    id: string;
    email: string;
    firstName: string | null;
    lastName: string | null;
    hasAvatar: boolean;
    managedBy: string | null;
    siteUrl: string;
    signedInAt: number;
    checkedAt: number;
    owner: boolean;
};
export type MachineStatus = {
    instanceId: string | null;
    relay: 'none' | 'claimed' | 'conflict';
};
export type AccountAccessEvent = {
    type: 'reconcile';
    reconcile: AccountReconcile;
} | {
    type: 'gone' | 'lapsed';
    accountId: string;
};
export type SignInState = {
    userCode: string;
    verificationUri: string;
    verificationUriComplete: string | null;
    expiresAt: number;
    state: 'waiting' | 'denied' | 'expired' | 'failed';
};
export type AccountStatus = {
    available: false;
    reason: 'not_launched' | 'enterprise_mode';
} | {
    available: true;
    apiHost: string;
    production: boolean;
    accounts: PublicAccount[];
    signIn: SignInState | null;
    reachable: boolean;
    machine: MachineStatus | null;
};
export type AccountChangedEvent = {
    type: 'openchamber:account.changed';
    properties: {
        status: AccountStatus;
        signedOutRemotely: string[];
    };
};
export declare class AccountUnavailableError extends Error {
    readonly reason: 'not_launched' | 'enterprise_mode' | 'not_enabled' | 'unreachable';
    constructor(reason: AccountUnavailableError['reason'], detail?: string);
}
export declare const createOpenChamberAccountRuntime: ({ dataDir, resolveApiUrl, productionApiUrl, isEnterpriseMode, watchPolicy, fetchImpl, device, serverInstallId, broadcast, getRelayIdentity, onSignedOut, now, store, }: {
    dataDir: string;
    resolveApiUrl: () => string | null;
    productionApiUrl: string;
    isEnterpriseMode: () => boolean;
    watchPolicy: (onChange: () => void) => () => void;
    fetchImpl: typeof fetch;
    device: Omit<DeviceInfo, 'installId'>;
    serverInstallId: () => Promise<string | null>;
    broadcast: (event: AccountChangedEvent) => void;
    getRelayIdentity?: () => Promise<RelayIdentity | null>;
    onSignedOut?: ((accountId: string, deviceId: string) => void) | undefined;
    now?: () => number;
    store?: AccountStore;
}) => {
    status: () => AccountStatus;
    credentials(): {
        accountId: string;
        apiUrl: string;
        token: string;
        deviceId: string;
    }[];
    startSignIn({ installId }: {
        installId: string | null;
    }): Promise<SignInState>;
    cancelSignIn(): void;
    signOut(accountId: string): Promise<{
        revoked: boolean;
    }>;
    refresh(): Promise<AccountStatus>;
    lease: () => import("./machine.js").AccountLease | null;
    ownerApi(): {
        apiUrl: string;
        client: {
            startDevice: (device: DeviceInfo) => Promise<import("./api-client.js").NotEnabled | import("./api-client.js").Unreachable | {
                status: 'ok';
                start: import("./api-client.js").DeviceStart;
            }>;
            pollDevice: (deviceCode: string) => Promise<import("./api-client.js").PollResult>;
            getAccount: (token: string) => Promise<import("./api-client.js").AccountResult>;
            heartbeat: (token: string, body: import("./api-client.js").HeartbeatBody) => Promise<import("./api-client.js").NotEnabled | import("./api-client.js").Rejected | import("./api-client.js").Unreachable | {
                status: 'ok';
                answer: import("./api-client.js").HeartbeatAnswer;
            } | {
                status: 'revoked';
            }>;
            relayClaim: (token: string, claim: {
                publicKeyJwk: import("./api-client.js").PublicJwk;
                ts: number;
                sig: string;
            }) => Promise<import("./api-client.js").NotEnabled | import("./api-client.js").Rejected | import("./api-client.js").Unreachable | {
                status: 'ok';
                relayServerId: string;
            } | {
                status: 'claimed_by_other';
            } | {
                status: 'revoked';
            }>;
            listInstances: (token: string) => Promise<import("./api-client.js").NotEnabled | import("./api-client.js").Rejected | import("./api-client.js").Unreachable | {
                status: 'ok';
                instances: import("./api-client.js").AccountInstance[];
            } | {
                status: 'revoked';
            }>;
            listDevices: (token: string) => Promise<import("./api-client.js").NotEnabled | import("./api-client.js").Rejected | import("./api-client.js").Unreachable | {
                status: 'ok';
                devices: import("./api-client.js").AccountDevice[];
            } | {
                status: 'revoked';
            }>;
            createGrant: (token: string, instanceId: string) => Promise<import("./api-client.js").NotEnabled | import("./api-client.js").Rejected | import("./api-client.js").Unreachable | {
                status: 'ok';
                grant: string;
                expiresIn: number;
            } | {
                status: 'revoked';
            }>;
            wakeInstance: (token: string, instanceId: string) => Promise<import("./api-client.js").NotEnabled | import("./api-client.js").Rejected | import("./api-client.js").Unreachable | {
                status: 'ok';
            } | {
                status: 'unknown';
            } | {
                status: 'rate_limited';
            } | {
                status: 'revoked';
            }>;
            verifyGrant: (token: string, grant: string) => Promise<import("./api-client.js").NotEnabled | import("./api-client.js").Rejected | import("./api-client.js").Unreachable | {
                status: 'ok';
                verification: import("./api-client.js").GrantVerification;
            } | {
                status: 'revoked';
            }>;
            redeemLogin: (token: string, code: string, codeVerifier: string, browserDevice: import("./api-client.js").BrowserDeviceRequest | null) => Promise<import("./api-client.js").NotEnabled | import("./api-client.js").Rejected | import("./api-client.js").Unreachable | {
                status: 'ok';
                redemption: import("./api-client.js").LoginRedemption;
            } | {
                status: 'revoked';
            }>;
            pushDevices: (token: string) => Promise<import("./api-client.js").NotEnabled | import("./api-client.js").Rejected | import("./api-client.js").Unreachable | {
                status: 'ok';
                version: string;
                devices: import("./api-client.js").AccountPushDevice[];
            } | {
                status: 'revoked';
            }>;
            pushSend: (token: string, notifications: import("./api-client.js").AccountPushNotification[]) => Promise<import("./api-client.js").NotEnabled | import("./api-client.js").Rejected | import("./api-client.js").Unreachable | {
                status: 'ok';
                results: import("./api-client.js").AccountPushResults;
            } | {
                status: 'revoked';
            }>;
            pushClear: (token: string, clear: {
                deviceIds: string[];
                tags: string[];
                badge?: number;
            }) => Promise<import("./api-client.js").NotEnabled | import("./api-client.js").Rejected | import("./api-client.js").Unreachable | {
                status: 'ok';
                results: import("./api-client.js").AccountPushResults;
            } | {
                status: 'revoked';
            }>;
            revokeSelf: (token: string) => Promise<import("./api-client.js").RevokeResult>;
        };
        token: string;
        accountId: string;
        deviceId: string;
        instanceId: string | null;
        pushDevicesVersion: string | null;
    } | null;
    machines(accountId: string): Promise<import("./machine-list.js").AccountMachine[] | null>;
    connectGrant(accountId: string, instanceId: string): Promise<{
        status: 'not_signed_in';
        grant?: undefined;
        expiresIn?: undefined;
        code?: undefined;
        approvalUrl?: undefined;
    } | {
        status: 'ok';
        grant: string;
        expiresIn: number;
        code?: undefined;
        approvalUrl?: undefined;
    } | {
        grant?: undefined;
        expiresIn?: undefined;
        status: 'rejected';
        code: string;
        approvalUrl: string | null;
    }>;
    wake(instanceId: string): Promise<'woken' | 'unknown' | 'rate_limited' | 'not_signed_in'>;
    onAccess(listener: (event: AccountAccessEvent) => void): () => boolean;
    setHostEndpoints: (provider: () => Promise<HostEndpoints>) => void;
    endpointsChanged: () => undefined;
    avatar(accountId: string): {
        bytes: Buffer;
        contentType: string;
    } | null;
    start(): void;
    stop(): void;
};
export type OpenChamberAccountRuntime = ReturnType<typeof createOpenChamberAccountRuntime>;

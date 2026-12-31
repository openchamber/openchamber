import { type AccountKeysRuntime } from '../../vendor/account-core/index.js';
import type { RelayKeyStore } from '../relay/key-store.js';
import { type AccountAccessEvent, type AccountChangedEvent, type OpenChamberAccountRuntime } from './runtime.js';
import { type AccountPush } from './push.js';
import { type BrowserDeviceRequest, type PublicJwk, type SignedRelayRoute } from './api-client.js';
import type { BrowserDevices } from './browser-devices.js';
import type { LiveMembers, MembersChanged } from './live-members.js';
import type { RelayPairingCandidate, RelayStatus } from '../relay/service.js';
import { type AccountChannels } from './channel.js';
import type { Application, Request } from '../shared/http-contracts.js';
import type { VerifyAccountGrant } from '../client-auth/account-grant.js';
import type { ClientRevoker } from '../client-auth/client-revoker.js';
import { clientConnections } from '../client-auth/client-connections.js';
export declare const startServerAccountRuntime: ({ dataDir, appVersion, broadcast, crypto, relayKeyStore, onSignedOut }: {
    dataDir: string;
    appVersion: string;
    broadcast: (event: AccountChangedEvent) => void;
    crypto: typeof import('node:crypto');
    relayKeyStore: RelayKeyStore;
    onSignedOut?: (accountId: string, deviceId: string) => void;
}) => {
    status: () => import("./runtime.js").AccountStatus;
    credentials(): {
        accountId: string;
        apiUrl: string;
        token: string;
        deviceId: string;
    }[];
    startSignIn({ installId }: {
        installId: string | null;
    }): Promise<import("./runtime.js").SignInState>;
    cancelSignIn(): void;
    signOut(accountId: string): Promise<{
        revoked: boolean;
    }>;
    refresh(): Promise<import("./runtime.js").AccountStatus>;
    lease: () => import("./machine.js").AccountLease | null;
    ownerApi(): {
        apiUrl: string;
        client: {
            startDevice: (device: import("./api-client.js").DeviceInfo) => Promise<import("./api-client.js").NotEnabled | import("./api-client.js").Unreachable | {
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
                publicKeyJwk: PublicJwk;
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
            redeemLogin: (token: string, code: string, codeVerifier: string, browserDevice: BrowserDeviceRequest | null) => Promise<import("./api-client.js").NotEnabled | import("./api-client.js").Rejected | import("./api-client.js").Unreachable | {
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
    setHostEndpoints: (provider: () => Promise<import("./machine.js").HostEndpoints>) => void;
    endpointsChanged: () => undefined;
    avatar(accountId: string): {
        bytes: Buffer;
        contentType: string;
    } | null;
    start(): void;
    stop(): void;
};
type RelayServiceView = {
    getStatus: () => Promise<RelayStatus>;
    getRouteCandidate: () => Promise<RelayPairingCandidate | null>;
    subscribeState: (listener: () => void) => () => void;
    reconcile: () => Promise<void>;
};
type ChannelAccount = Pick<OpenChamberAccountRuntime, 'ownerApi' | 'lease' | 'onAccess' | 'endpointsChanged'>;
export declare const attachAccountWake: ({ account, relayService, channels, onHookEvent }: {
    account: ChannelAccount;
    relayService: Pick<RelayServiceView, 'getStatus' | 'reconcile'>;
    channels: Pick<AccountChannels, 'subscribe'>;
    onHookEvent?: (() => void) | undefined;
}) => {
    wake: {
        open(): void;
        end: () => void;
        active: () => boolean;
        dispose(): void;
    };
    dispose: () => void;
};
export declare const attachServerAccount: ({ app, account, keys, members, channels, clientRevoker, relayService, lanUrls, tunnelUrl, readSettings, localPort, onHookEvent }: {
    app: Application;
    onHookEvent?: () => void;
    channels: Pick<AccountChannels, 'subscribe'>;
    account: OpenChamberAccountRuntime;
    keys: MachineKeys;
    members: Pick<LiveMembers, 'onChange'>;
    clientRevoker: ClientRevoker;
    relayService: RelayServiceView;
    lanUrls: () => string[];
    tunnelUrl: () => string | null;
    readSettings: () => Promise<object>;
    localPort: () => number;
}) => {
    wake: {
        open(): void;
        end: () => void;
        active: () => boolean;
        dispose(): void;
    };
    dispose: () => void;
};
export type MachineKeys = Pick<AccountKeysRuntime, 'members' | 'sign' | 'status' | 'onKeys'>;
export declare const signedRelayRoute: (keys: Pick<MachineKeys, 'members' | 'sign'>, owner: {
    accountId: string;
    deviceId: string;
    instanceId: string | null;
}, route: {
    relayUrl: string;
    serverId: string;
    hostEncPubJwk: PublicJwk;
}) => Promise<SignedRelayRoute | null>;
export declare const signedDirectRoute: (keys: Pick<MachineKeys, 'members' | 'sign'>, owner: {
    accountId: string;
    deviceId: string;
    instanceId: string | null;
}, url: string) => Promise<string | null>;
export declare const endAccountAccess: ({ clientRevoker, connections }: {
    clientRevoker: Pick<ClientRevoker, 'revokeAccountClients' | 'revokeAllAccountClients' | 'closeAccountClientStreams'>;
    connections: Pick<typeof clientConnections, 'closeAccount'>;
}) => (event: AccountAccessEvent) => void;
export declare const endRemovedMembers: ({ clientRevoker, connections }: {
    clientRevoker: Pick<ClientRevoker, 'revokeRemovedMemberClients'>;
    connections: Pick<typeof clientConnections, 'closeBrowsersExcept'>;
}) => MembersChanged;
export declare const mayRequestConnectGrant: (login: Pick<AccountLogin, 'isCurrent'>) => (req: Request, accountId: string) => boolean;
type LeasedAccount = Pick<OpenChamberAccountRuntime, 'ownerApi' | 'lease'>;
export declare const accountPushFor: (account: () => LeasedAccount) => AccountPush;
export declare const createNonceCache: (now?: () => number) => (deviceId: string, nonce: string) => boolean;
export declare const accountGrantVerifier: (account: () => LeasedAccount, keys: Pick<MachineKeys, 'members'>, seenNonce?: (deviceId: string, nonce: string) => boolean) => VerifyAccountGrant;
export type AccountLogin = {
    target: () => {
        apiUrl: string;
        instanceId: string;
        accountId: string;
        accessEpoch: number;
    } | null;
    redeem: (code: string, codeVerifier: string, browserDevice: BrowserDeviceRequest | null) => Promise<{
        status: 'ok';
        account: {
            id: string;
            email: string;
            name: string;
            accessEpoch: number;
        };
        access: 'owner' | 'shared' | 'member' | 'viewer';
        browserDevice: {
            id: string;
            token: string;
        } | null;
    } | {
        status: 'rejected';
        reason: string;
    } | {
        status: 'unavailable';
    }>;
    isCurrent: (accountId: string, accessEpoch: number) => boolean;
    browserLive: (accountId: string, browserDeviceId: string) => Promise<boolean>;
    browsers: BrowserDevices;
};
export declare const accountLoginFor: (account: () => OpenChamberAccountRuntime, browsers: BrowserDevices) => AccountLogin;
export {};

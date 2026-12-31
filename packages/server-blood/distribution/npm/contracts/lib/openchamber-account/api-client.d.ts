import { z } from 'zod';
export declare const accountSchema: z.ZodObject<{
    id: z.ZodString;
    email: z.ZodString;
    emailVerified: z.ZodCatch<z.ZodBoolean>;
    pendingEmail: z.ZodCatch<z.ZodNullable<z.ZodString>>;
    firstName: z.ZodCatch<z.ZodNullable<z.ZodString>>;
    lastName: z.ZodCatch<z.ZodNullable<z.ZodString>>;
    avatarUrl: z.ZodCatch<z.ZodNullable<z.ZodString>>;
    managed: z.ZodCatch<z.ZodNullable<z.ZodObject<{
        orgId: z.ZodString;
        orgName: z.ZodString;
    }, z.core.$strip>>>;
    createdAt: z.ZodCatch<z.ZodNumber>;
}, z.core.$strip>;
export type AccountProfile = z.infer<typeof accountSchema>;
declare const deviceStartSchema: z.ZodObject<{
    deviceCode: z.ZodString;
    userCode: z.ZodString;
    verificationUri: z.ZodString;
    verificationUriComplete: z.ZodOptional<z.ZodString>;
    expiresIn: z.ZodNumber;
    interval: z.ZodCatch<z.ZodNumber>;
}, z.core.$strip>;
export type DeviceStart = z.infer<typeof deviceStartSchema>;
export declare const publicJwkSchema: z.ZodObject<{
    kty: z.ZodLiteral<"EC">;
    crv: z.ZodLiteral<"P-256">;
    x: z.ZodString;
    y: z.ZodString;
}, z.core.$strip>;
export type PublicJwk = z.infer<typeof publicJwkSchema>;
export type SignedRelayRoute = {
    relayUrl: string;
    hostEncPubJwk: PublicJwk;
    sig: string;
};
declare const heartbeatAnswerSchema: z.ZodObject<{
    instance: z.ZodObject<{
        id: z.ZodString;
    }, z.core.$strip>;
    nextHeartbeatSec: z.ZodCatch<z.ZodNumber>;
    owner: z.ZodObject<{
        accountId: z.ZodString;
        accessEpoch: z.ZodNumber;
    }, z.core.$strip>;
    liveDeviceIds: z.ZodArray<z.ZodString>;
    pushDevicesVersion: z.ZodCatch<z.ZodNullable<z.ZodString>>;
}, z.core.$strip>;
export type HeartbeatAnswer = z.infer<typeof heartbeatAnswerSchema>;
export type HeartbeatBody = {
    name: string;
    endpoints: {
        lanUrl?: string;
        lanSig?: string;
        tunnelUrl?: string;
        relay?: boolean;
        relayRoute?: SignedRelayRoute;
        loginCallbacks?: string[];
    };
    version: string;
    platform: string;
    installId?: string;
};
declare const instanceSchema: z.ZodObject<{
    id: z.ZodString;
    name: z.ZodString;
    online: z.ZodBoolean;
    lastSeenAt: z.ZodNumber;
    version: z.ZodCatch<z.ZodNullable<z.ZodString>>;
    platform: z.ZodCatch<z.ZodNullable<z.ZodString>>;
    relayServerId: z.ZodCatch<z.ZodNullable<z.ZodString>>;
    endpoints: z.ZodCatch<z.ZodObject<{
        lanUrl: z.ZodOptional<z.ZodString>;
        lanSig: z.ZodCatch<z.ZodOptional<z.ZodString>>;
        tunnelUrl: z.ZodOptional<z.ZodString>;
        relay: z.ZodOptional<z.ZodBoolean>;
        relayRoute: z.ZodCatch<z.ZodOptional<z.ZodObject<{
            relayUrl: z.ZodString;
            hostEncPubJwk: z.ZodObject<{
                kty: z.ZodLiteral<"EC">;
                crv: z.ZodLiteral<"P-256">;
                x: z.ZodString;
                y: z.ZodString;
            }, z.core.$strip>;
            sig: z.ZodCatch<z.ZodNullable<z.ZodString>>;
        }, z.core.$strip>>>;
    }, z.core.$strip>>;
    deviceId: z.ZodString;
    self: z.ZodCatch<z.ZodBoolean>;
    access: z.ZodEnum<{
        member: "member";
        owner: "owner";
        shared: "shared";
        viewer: "viewer";
    }>;
    owner: z.ZodObject<{
        type: z.ZodEnum<{
            account: "account";
            org: "org";
        }>;
        id: z.ZodString;
        name: z.ZodString;
    }, z.core.$strip>;
}, z.core.$strip>;
export type AccountInstance = z.infer<typeof instanceSchema>;
declare const deviceSchema: z.ZodObject<{
    id: z.ZodString;
    name: z.ZodNullable<z.ZodString>;
    kind: z.ZodString;
    platform: z.ZodCatch<z.ZodNullable<z.ZodString>>;
    model: z.ZodCatch<z.ZodNullable<z.ZodString>>;
    appVersion: z.ZodCatch<z.ZodNullable<z.ZodString>>;
    createdAt: z.ZodNumber;
    lastSeenAt: z.ZodCatch<z.ZodNullable<z.ZodNumber>>;
    current: z.ZodCatch<z.ZodBoolean>;
    push: z.ZodCatch<z.ZodBoolean>;
    instance: z.ZodCatch<z.ZodNullable<z.ZodObject<{
        id: z.ZodString;
    }, z.core.$strip>>>;
}, z.core.$strip>;
export type AccountDevice = z.infer<typeof deviceSchema>;
declare const grantVerifySchema: z.ZodObject<{
    account: z.ZodObject<{
        id: z.ZodString;
        email: z.ZodString;
        name: z.ZodString;
    }, z.core.$strip>;
    device: z.ZodObject<{
        id: z.ZodString;
        name: z.ZodNullable<z.ZodString>;
        kind: z.ZodString;
        platform: z.ZodNullable<z.ZodString>;
    }, z.core.$strip>;
    access: z.ZodEnum<{
        member: "member";
        owner: "owner";
        shared: "shared";
        viewer: "viewer";
    }>;
}, z.core.$strip>;
export type GrantVerification = z.infer<typeof grantVerifySchema>;
declare const loginRedeemSchema: z.ZodObject<{
    account: z.ZodObject<{
        id: z.ZodString;
        email: z.ZodString;
        name: z.ZodString;
        avatarUrl: z.ZodCatch<z.ZodNullable<z.ZodString>>;
        accessEpoch: z.ZodNumber;
    }, z.core.$strip>;
    access: z.ZodEnum<{
        member: "member";
        owner: "owner";
        shared: "shared";
        viewer: "viewer";
    }>;
    browserDevice: z.ZodOptional<z.ZodObject<{
        id: z.ZodString;
        token: z.ZodString;
    }, z.core.$strip>>;
}, z.core.$strip>;
export type BrowserDeviceRequest = {
    name: string;
    platform: string;
};
export type LoginRedemption = z.infer<typeof loginRedeemSchema>;
declare const pushDeviceSchema: z.ZodObject<{
    deviceId: z.ZodString;
    platform: z.ZodEnum<{
        android: "android";
        ios: "ios";
    }>;
    sealPublicJwk: z.ZodObject<{
        kty: z.ZodLiteral<"EC">;
        crv: z.ZodLiteral<"P-256">;
        x: z.ZodString;
        y: z.ZodString;
    }, z.core.$strip>;
}, z.core.$strip>;
export type AccountPushDevice = z.infer<typeof pushDeviceSchema>;
declare const pushResultsSchema: z.ZodObject<{
    results: z.ZodArray<z.ZodObject<{
        deviceId: z.ZodString;
        ok: z.ZodBoolean;
        status: z.ZodCatch<z.ZodNullable<z.ZodNumber>>;
        reason: z.ZodOptional<z.ZodString>;
    }, z.core.$strip>>;
    skipped: z.ZodCatch<z.ZodArray<z.ZodString>>;
}, z.core.$strip>;
export type AccountPushResults = z.infer<typeof pushResultsSchema>;
export type AccountPushNotification = {
    deviceId: string;
    sealed: string;
    collapseId?: string;
    badge?: number;
};
export type Rejected = {
    status: 'rejected';
    code: string;
    httpStatus: number;
    approvalUrl?: string;
};
export type DeviceInfo = {
    deviceName: string;
    kind: 'desktop' | 'server' | 'mobile';
    platform: string;
    appVersion: string;
    installId: string | null;
};
export type Unreachable = {
    status: 'unreachable';
    detail: string;
};
export type NotEnabled = {
    status: 'not_enabled';
};
export type PollResult = {
    status: 'approved';
    token: string;
    deviceId: string;
    account: AccountProfile;
} | {
    status: 'pending';
} | {
    status: 'slow_down';
} | {
    status: 'denied' | 'expired' | 'invalid';
} | NotEnabled | Unreachable;
export type AccountResult = {
    status: 'ok';
    account: AccountProfile;
} | {
    status: 'revoked';
} | NotEnabled | Unreachable;
export type RevokeResult = {
    status: 'revoked';
} | NotEnabled | Unreachable;
export declare const createAccountApiClient: ({ baseUrl, fetchImpl, userAgent }: {
    baseUrl: string;
    fetchImpl: typeof fetch;
    userAgent: string;
}) => {
    startDevice: (device: DeviceInfo) => Promise<NotEnabled | Unreachable | {
        status: 'ok';
        start: DeviceStart;
    }>;
    pollDevice: (deviceCode: string) => Promise<PollResult>;
    getAccount: (token: string) => Promise<AccountResult>;
    heartbeat: (token: string, body: HeartbeatBody) => Promise<NotEnabled | Rejected | Unreachable | {
        status: 'ok';
        answer: HeartbeatAnswer;
    } | {
        status: 'revoked';
    }>;
    relayClaim: (token: string, claim: {
        publicKeyJwk: PublicJwk;
        ts: number;
        sig: string;
    }) => Promise<NotEnabled | Rejected | Unreachable | {
        status: 'ok';
        relayServerId: string;
    } | {
        status: 'claimed_by_other';
    } | {
        status: 'revoked';
    }>;
    listInstances: (token: string) => Promise<NotEnabled | Rejected | Unreachable | {
        status: 'ok';
        instances: AccountInstance[];
    } | {
        status: 'revoked';
    }>;
    listDevices: (token: string) => Promise<NotEnabled | Rejected | Unreachable | {
        status: 'ok';
        devices: AccountDevice[];
    } | {
        status: 'revoked';
    }>;
    createGrant: (token: string, instanceId: string) => Promise<NotEnabled | Rejected | Unreachable | {
        status: 'ok';
        grant: string;
        expiresIn: number;
    } | {
        status: 'revoked';
    }>;
    wakeInstance: (token: string, instanceId: string) => Promise<NotEnabled | Rejected | Unreachable | {
        status: 'ok';
    } | {
        status: 'unknown';
    } | {
        status: 'rate_limited';
    } | {
        status: 'revoked';
    }>;
    verifyGrant: (token: string, grant: string) => Promise<NotEnabled | Rejected | Unreachable | {
        status: 'ok';
        verification: GrantVerification;
    } | {
        status: 'revoked';
    }>;
    redeemLogin: (token: string, code: string, codeVerifier: string, browserDevice: BrowserDeviceRequest | null) => Promise<NotEnabled | Rejected | Unreachable | {
        status: 'ok';
        redemption: LoginRedemption;
    } | {
        status: 'revoked';
    }>;
    pushDevices: (token: string) => Promise<NotEnabled | Rejected | Unreachable | {
        status: 'ok';
        version: string;
        devices: AccountPushDevice[];
    } | {
        status: 'revoked';
    }>;
    pushSend: (token: string, notifications: AccountPushNotification[]) => Promise<NotEnabled | Rejected | Unreachable | {
        status: 'ok';
        results: AccountPushResults;
    } | {
        status: 'revoked';
    }>;
    pushClear: (token: string, clear: {
        deviceIds: string[];
        tags: string[];
        badge?: number;
    }) => Promise<NotEnabled | Rejected | Unreachable | {
        status: 'ok';
        results: AccountPushResults;
    } | {
        status: 'revoked';
    }>;
    revokeSelf: (token: string) => Promise<RevokeResult>;
};
export type AccountApiClient = ReturnType<typeof createAccountApiClient>;
export {};

import { z } from 'zod';
import { type AccountKeysRuntime, type AccountMembers } from '../../vendor/account-core/index.js';
export declare const BROWSER_DEVICES_FILE = "account-browser-devices.json";
export declare const BROWSER_LIVENESS_TTL_MS: number;
declare const recordSchema: z.ZodObject<{
    deviceId: z.ZodString;
    token: z.ZodString;
    apiUrl: z.ZodString;
    encPub: z.ZodString;
    signPub: z.ZodString;
}, z.core.$strip>;
export type BrowserDeviceRecord = z.infer<typeof recordSchema>;
export type BrowserMembership = {
    status: 'member' | 'revoked' | 'absent' | 'other_key';
    members: AccountMembers;
} | {
    status: 'unavailable';
    reason: 'needs_setup' | 'not_ready' | 'unknown';
};
type Keys = Pick<AccountKeysRuntime, 'members' | 'status'>;
export declare const createBrowserDevices: ({ dataDir, keys, now, fetchImpl }: {
    dataDir: string;
    keys: Keys;
    now?: () => number;
    fetchImpl?: typeof fetch;
}) => {
    find(accountId: string, apiUrl: string, keyIds: string[]): (BrowserDeviceRecord & {
        keyId: string;
    }) | null;
    save(accountId: string, keyId: string, record: BrowserDeviceRecord): void;
    drop(accountId: string, keyId: string): void;
    forget(accountId: string): void;
    membership: (accountId: string, deviceId: string, signPub: string | null, fresh: boolean) => Promise<BrowserMembership>;
    keysApi: (record: Pick<BrowserDeviceRecord, 'apiUrl' | 'token'>) => {
        status: () => Promise<{
            state: "none" | "ready";
            incarnation: string | null;
            generation: number;
            head: {
                seq: number;
                digest: string;
            } | null;
            enrolled: boolean;
            revocations: string[];
            hasRecovery: boolean;
            devices: {
                id: string;
                kind: string;
                name: string | null;
            }[];
            pendingEnrolments: {
                id: string;
                deviceId: string;
                createdAt: number;
                encPub?: string | undefined;
                signPub?: string | undefined;
                enrolNonce?: string | undefined;
                tag?: string | undefined;
                commit?: string | null | undefined;
                challenge?: {
                    nonce: string;
                    deviceId: string;
                } | null | undefined;
                reveal?: string | null | undefined;
            }[];
        }>;
        heads: (after?: number) => Promise<import("../../vendor/account-core/index.js").SignedHead[]>;
        keyring: () => Promise<{
            keyring: Uint8Array<ArrayBufferLike>;
        }>;
        wrap: () => Promise<{
            wrap: Uint8Array<ArrayBufferLike>;
        }>;
        setup: (body: {
            head: {
                bytes: string;
                signature: string;
            };
            keyring: string;
            wrap: string;
            recoveryWrap: string;
            recoveryBox: string;
            recoveryAdmissionHash: string;
        }) => Promise<{
            ok: true;
            head: {
                seq: number;
                digest: string;
            };
        }>;
        createEnrolment: (body: {
            id: string;
            encPub: string;
            signPub: string;
            enrolNonce: string;
            tag: string;
            commit?: string;
        }) => Promise<{
            expiresAt: number;
        }>;
        enrolment: (id: string) => Promise<{
            status: "approved" | "cancelled" | "denied" | "expired" | "failed" | "pending";
            wrap: Uint8Array<ArrayBufferLike> | null;
            challenge: {
                nonce: string;
                deviceId: string;
            } | null;
            reveal: string | null;
        }>;
        challengeEnrolment: (id: string, nonce: string) => Promise<"set" | "taken">;
        revealEnrolment: (id: string, secret: string) => Promise<void>;
        approve: (id: string, body: {
            prevHead: string;
            head: {
                bytes: string;
                signature: string;
            };
            wrap: string;
        }) => Promise<{
            ok: true;
            head: {
                seq: number;
                digest: string;
            };
        }>;
        failEnrolment: (id: string) => Promise<string>;
        cancelEnrolment: (id: string) => Promise<'cancelled' | 'approved' | 'ended'>;
        denyEnrolment: (id: string) => Promise<void>;
        rotate: (body: import("../../vendor/account-core/index.js").RotateBody) => Promise<{
            ok: true;
            head: {
                seq: number;
                digest: string;
            };
        }>;
        openRecovery: (admission: Uint8Array) => Promise<{
            recoveryBox: Uint8Array<ArrayBufferLike>;
            recoveryWrap: Uint8Array<ArrayBufferLike>;
            heads: import("../../vendor/account-core/index.js").SignedHead[];
            keyring: Uint8Array<ArrayBufferLike>;
        }>;
        addSelf: (body: {
            prevHead: string;
            head: {
                bytes: string;
                signature: string;
            };
            wrap: string;
        }) => Promise<{
            ok: true;
            head: {
                seq: number;
                digest: string;
            };
        }>;
        devices: () => Promise<{
            id: string;
            name: string | null;
            kind: string;
        }[]>;
    };
    revision: (accountId: string) => number;
    vouch(accountId: string, deviceId: string, since: number): boolean;
    isLive: (accountId: string, deviceId: string) => Promise<boolean>;
    settle(accountId: string, liveDeviceIds: ReadonlySet<string>): void;
    wasLive(accountId: string, deviceId: string): boolean;
};
export type BrowserDevices = ReturnType<typeof createBrowserDevices>;
export {};

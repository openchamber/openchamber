import { z } from 'zod';
declare const machineSchema: z.ZodObject<{
    instanceId: z.ZodNullable<z.ZodString>;
    relayServerId: z.ZodNullable<z.ZodString>;
    relayClaim: z.ZodEnum<{
        claimed: "claimed";
        conflict: "conflict";
        none: "none";
    }>;
    lastHeartbeatAt: z.ZodNullable<z.ZodNumber>;
    accessEpoch: z.ZodNullable<z.ZodNumber>;
    liveDeviceIds: z.ZodArray<z.ZodString>;
    pushDevicesVersion: z.ZodNullable<z.ZodString>;
}, z.core.$strip>;
export type MachineState = z.infer<typeof machineSchema>;
export declare const EMPTY_MACHINE: MachineState;
declare const signedInAccountSchema: z.ZodObject<{
    apiUrl: z.ZodString;
    accountId: z.ZodString;
    deviceId: z.ZodString;
    siteUrl: z.ZodString;
    token: z.ZodString;
    profile: z.ZodObject<{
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
    avatar: z.ZodNullable<z.ZodObject<{
        sourceUrl: z.ZodString;
        contentType: z.ZodString;
    }, z.core.$strip>>;
    installId: z.ZodNullable<z.ZodString>;
    signedInAt: z.ZodNumber;
    checkedAt: z.ZodNumber;
    machine: z.ZodDefault<z.ZodObject<{
        instanceId: z.ZodNullable<z.ZodString>;
        relayServerId: z.ZodNullable<z.ZodString>;
        relayClaim: z.ZodEnum<{
            claimed: "claimed";
            conflict: "conflict";
            none: "none";
        }>;
        lastHeartbeatAt: z.ZodNullable<z.ZodNumber>;
        accessEpoch: z.ZodNullable<z.ZodNumber>;
        liveDeviceIds: z.ZodArray<z.ZodString>;
        pushDevicesVersion: z.ZodNullable<z.ZodString>;
    }, z.core.$strip>>;
}, z.core.$strip>;
declare const pendingRevocationSchema: z.ZodObject<{
    apiUrl: z.ZodString;
    token: z.ZodString;
    since: z.ZodNumber;
}, z.core.$strip>;
declare const fileSchema: z.ZodObject<{
    version: z.ZodLiteral<1>;
    accounts: z.ZodArray<z.ZodObject<{
        apiUrl: z.ZodString;
        accountId: z.ZodString;
        deviceId: z.ZodString;
        siteUrl: z.ZodString;
        token: z.ZodString;
        profile: z.ZodObject<{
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
        avatar: z.ZodNullable<z.ZodObject<{
            sourceUrl: z.ZodString;
            contentType: z.ZodString;
        }, z.core.$strip>>;
        installId: z.ZodNullable<z.ZodString>;
        signedInAt: z.ZodNumber;
        checkedAt: z.ZodNumber;
        machine: z.ZodDefault<z.ZodObject<{
            instanceId: z.ZodNullable<z.ZodString>;
            relayServerId: z.ZodNullable<z.ZodString>;
            relayClaim: z.ZodEnum<{
                claimed: "claimed";
                conflict: "conflict";
                none: "none";
            }>;
            lastHeartbeatAt: z.ZodNullable<z.ZodNumber>;
            accessEpoch: z.ZodNullable<z.ZodNumber>;
            liveDeviceIds: z.ZodArray<z.ZodString>;
            pushDevicesVersion: z.ZodNullable<z.ZodString>;
        }, z.core.$strip>>;
    }, z.core.$strip>>;
    pendingRevocations: z.ZodArray<z.ZodObject<{
        apiUrl: z.ZodString;
        token: z.ZodString;
        since: z.ZodNumber;
    }, z.core.$strip>>;
}, z.core.$strip>;
export type SignedInAccount = z.infer<typeof signedInAccountSchema>;
export type PendingRevocation = z.infer<typeof pendingRevocationSchema>;
export type AccountFile = z.infer<typeof fileSchema>;
export declare const AVATAR_MAX_BYTES: number;
export declare const isAvatarContentType: (value: string) => boolean;
export declare const createAccountStore: ({ dataDir, now }: {
    dataDir: string;
    now?: () => number;
}) => {
    filePath: string;
    read: () => {
        version: 1;
        accounts: {
            apiUrl: string;
            accountId: string;
            deviceId: string;
            siteUrl: string;
            token: string;
            profile: {
                id: string;
                email: string;
                emailVerified: boolean;
                pendingEmail: string | null;
                firstName: string | null;
                lastName: string | null;
                avatarUrl: string | null;
                managed: {
                    orgId: string;
                    orgName: string;
                } | null;
                createdAt: number;
            };
            avatar: {
                sourceUrl: string;
                contentType: string;
            } | null;
            installId: string | null;
            signedInAt: number;
            checkedAt: number;
            machine: {
                instanceId: string | null;
                relayServerId: string | null;
                relayClaim: "claimed" | "conflict" | "none";
                lastHeartbeatAt: number | null;
                accessEpoch: number | null;
                liveDeviceIds: string[];
                pushDevicesVersion: string | null;
            };
        }[];
        pendingRevocations: {
            apiUrl: string;
            token: string;
            since: number;
        }[];
    };
    update(change: (file: AccountFile) => AccountFile): {
        version: 1;
        accounts: {
            apiUrl: string;
            accountId: string;
            deviceId: string;
            siteUrl: string;
            token: string;
            profile: {
                id: string;
                email: string;
                emailVerified: boolean;
                pendingEmail: string | null;
                firstName: string | null;
                lastName: string | null;
                avatarUrl: string | null;
                managed: {
                    orgId: string;
                    orgName: string;
                } | null;
                createdAt: number;
            };
            avatar: {
                sourceUrl: string;
                contentType: string;
            } | null;
            installId: string | null;
            signedInAt: number;
            checkedAt: number;
            machine: {
                instanceId: string | null;
                relayServerId: string | null;
                relayClaim: "claimed" | "conflict" | "none";
                lastHeartbeatAt: number | null;
                accessEpoch: number | null;
                liveDeviceIds: string[];
                pushDevicesVersion: string | null;
            };
        }[];
        pendingRevocations: {
            apiUrl: string;
            token: string;
            since: number;
        }[];
    };
    readAvatar(entry: SignedInAccount): {
        bytes: Buffer;
        contentType: string;
    } | null;
    writeAvatar(entry: Pick<SignedInAccount, 'apiUrl' | 'accountId'>, bytes: Uint8Array): void;
    removeAvatar(entry: Pick<SignedInAccount, 'apiUrl' | 'accountId'>): void;
};
export type AccountStore = ReturnType<typeof createAccountStore>;
export {};

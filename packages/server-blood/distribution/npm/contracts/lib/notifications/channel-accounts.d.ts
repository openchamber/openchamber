import fs from 'node:fs/promises';
import { z } from 'zod';
export declare const notificationChannelsPersistPath: (dataDir: string) => string;
declare const accountSchema: z.ZodObject<{
    id: z.ZodString;
    login: z.ZodNullable<z.ZodString>;
    name: z.ZodOptional<z.ZodString>;
    token: z.ZodString;
    connectedAt: z.ZodNumber;
    status: z.ZodEnum<{
        invalid: "invalid";
        valid: "valid";
    }>;
    invalidReason: z.ZodOptional<z.ZodString>;
}, z.core.$strict>;
declare const channelSchema: z.ZodObject<{
    revision: z.ZodOptional<z.ZodString>;
    instance: z.ZodString;
    account: z.ZodObject<{
        id: z.ZodString;
        login: z.ZodNullable<z.ZodString>;
        name: z.ZodOptional<z.ZodString>;
        token: z.ZodString;
        connectedAt: z.ZodNumber;
        status: z.ZodEnum<{
            invalid: "invalid";
            valid: "valid";
        }>;
        invalidReason: z.ZodOptional<z.ZodString>;
    }, z.core.$strict>;
}, z.core.$strict>;
export type NotificationChannelAccount = z.infer<typeof accountSchema>;
export type StoredNotificationChannel = z.infer<typeof channelSchema>;
export interface PublicNotificationChannel {
    instance: string;
    account: Omit<NotificationChannelAccount, 'token'>;
}
export declare const createNotificationChannelAccounts: ({ persistPath, now, fsImpl }: {
    persistPath: string;
    now?: () => number;
    fsImpl?: typeof fs;
}) => Readonly<{
    beginConnect: (providerId: string) => symbol;
    cancelConnect: (providerId: string) => boolean;
    read: (providerId: string) => Promise<{
        revision?: string | undefined;
        instance: string;
        account: {
            id: string;
            login: string | null;
            name?: string | undefined;
            token: string;
            connectedAt: number;
            status: "invalid" | "valid";
            invalidReason?: string | undefined;
        };
    }>;
    publicView: (providerId: string) => Promise<PublicNotificationChannel | null>;
    list: () => Promise<{
        [k: string]: PublicNotificationChannel | null;
    }>;
    set: (providerId: string, { instance, token, account }: {
        instance: string;
        token: string;
        account: Pick<NotificationChannelAccount, 'id' | 'login' | 'name'>;
    }, expectedConnection?: symbol) => Promise<PublicNotificationChannel | null>;
    markInvalid: (providerId: string, reason?: string, expectedChannel?: StoredNotificationChannel) => Promise<boolean>;
    remove: (providerId: string) => Promise<boolean>;
}>;
export {};

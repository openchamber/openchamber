import type { IncomingMessage } from 'node:http';
import type { JWTPayload } from 'jose';
import { z } from 'zod';
import type { AccountLogin } from '../openchamber-account/server.js';
import type { PasskeyAccount } from './ui-passkeys.js';
type SessionRequest = Pick<IncomingMessage, 'headers'>;
declare const BROWSER_REMOVED = "browser_removed";
export declare const accountClaimsSchema: z.ZodObject<{
    accountId: z.ZodString;
    accessEpoch: z.ZodNumber;
    browserDeviceId: z.ZodOptional<z.ZodString>;
}, z.core.$strip>;
export type SessionAccount = PasskeyAccount & {
    browserDeviceId?: string | undefined;
};
export type AccountSessionVerdict = {
    valid: false;
    browserRemoved: boolean;
} | {
    valid: true;
    account: SessionAccount;
};
export declare const checkAccountClaims: (payload: JWTPayload | SessionAccount, accountLogin: Pick<AccountLogin, 'isCurrent' | 'browserLive'> | null) => Promise<AccountSessionVerdict>;
type SessionClaims = {
    type: 'ui-session';
    accountId: string;
    accessEpoch: number;
    browserDeviceId?: string;
};
type LockedAccountLogin = {
    available: boolean;
    ended?: typeof BROWSER_REMOVED;
};
export declare const sessionClaimsOf: (account: SessionAccount) => SessionClaims;
export declare const markBrowserRemoved: (req: SessionRequest) => void;
export declare const lockedAccountLogin: (status: {
    available: boolean;
}, req: SessionRequest) => LockedAccountLogin;
export declare const endedSessionCookies: (req: SessionRequest, secure: boolean, reported: boolean) => string[];
export {};

import type { Application, Request, Response } from '../shared/http-contracts.js';
import type { BrowserDeviceRequest } from '../openchamber-account/api-client.js';
import type { BrowserDevices } from '../openchamber-account/browser-devices.js';
import type { PasskeyAccount } from './ui-passkeys.js';
export declare const ACCOUNT_BROWSER_PATH = "/auth/account/browser";
export declare const ACCOUNT_BROWSER_STEP_PARAM = "account_login";
export type BrowserSessionAccount = PasskeyAccount & {
    browserDeviceId: string;
};
type Step = {
    account: PasskeyAccount;
    tunnel: boolean;
    returnPath: string;
    instanceId: string;
    apiUrl: string;
    device: {
        id: string;
        token: string;
        keyId: string | null;
    };
    keys: {
        encPub: string;
        signPub: string;
    } | null;
    enrolment: {
        id: string;
        expiresAt: number;
    } | null;
    challenge: string | null;
    createdAt: number;
};
export type BrowserStepStart = Omit<Step, 'keys' | 'enrolment' | 'challenge' | 'createdAt'>;
export type AccountBrowserDependencies = {
    browsers: BrowserDevices;
    isCurrent: (account: PasskeyAccount) => boolean;
    issueUiSession: (req: Request, res: Response, account: BrowserSessionAccount) => Promise<boolean>;
    issueTunnelSession: (req: Request, res: Response, account: BrowserSessionAccount) => Promise<boolean>;
    isSecureRequest: (req: Request) => boolean;
    now: () => number;
};
export declare const browserDeviceRequest: (userAgent: string) => BrowserDeviceRequest;
export declare const createAccountBrowserStep: ({ browsers, isCurrent, issueUiSession, issueTunnelSession, isSecureRequest, now }: AccountBrowserDependencies) => {
    open: (req: Request, start: BrowserStepStart) => string;
    register: (app: Application) => void;
};
export {};

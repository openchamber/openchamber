import type { Application, Request, Response } from '../shared/http-contracts.js';
import type { AccountLogin } from '../openchamber-account/server.js';
import type { RequestAccount } from '../client-auth/client-connections.js';
import { type BrowserSessionAccount } from './account-browser.js';
interface AccountLoginRouteDependencies {
    accountLogin: AccountLogin;
    advertisedOrigins: (req: Request) => Promise<Array<string | null | undefined>>;
    classifyRequestScope: (req: Request) => 'local' | 'tunnel' | 'unknown-public';
    uiSessionsEnabled: () => boolean;
    issueUiSession: (req: Request, res: Response, account: BrowserSessionAccount) => Promise<boolean>;
    issueTunnelSession: (req: Request, res: Response, account: BrowserSessionAccount, isAuthorized: () => boolean) => Promise<boolean>;
    authorizeTunnelAccounts?: (isAuthorized: (account: RequestAccount) => boolean) => void;
    now?: () => number;
}
export declare const safeReturnPath: (value: string | undefined) => string;
export declare const registerAccountLoginRoutes: (app: Application, dependencies: AccountLoginRouteDependencies) => void;
export {};

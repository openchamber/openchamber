import type { Application, ExpressFactory, Request, RequestHandler } from '../shared/http-contracts.js';
export declare const ACCOUNT_CONSENT_ROUTE = "/api/openchamber/node/account-consent";
export declare const ACCOUNT_CONSENT_EVENT = "openchamber:account-consent.changed";
export declare const ACCOUNT_CONSENT_MS: number;
export type ConsentState = 'not-needed' | 'pending' | 'allowed' | 'declined' | 'expired';
export interface ConsentClient {
    id: string;
    label: string;
    clientKind: string | null;
    authMethod: string | null;
}
export interface AccountConsentDependencies {
    clientOfToken: (token: string, req: Request) => Promise<ConsentClient | null>;
    broadcast: (event: {
        type: typeof ACCOUNT_CONSENT_EVENT;
        properties: Record<string, never>;
    }) => void;
    now?: () => number;
}
export declare const hubConsented: (client: Pick<ConsentClient, 'authMethod'>) => boolean;
export declare function createAccountConsent({ clientOfToken, broadcast, now }: AccountConsentDependencies): {
    guard: RequestHandler;
    registerRoutes: (app: Application, express: ExpressFactory) => void;
    hubConsents: (req: Request) => Promise<boolean>;
};

interface BrokerTransaction {
    url: string;
    claimSecret: string | null;
}
interface BrokerReceipt extends BrokerTransaction {
    state: string;
}
interface AuthorizationCallback {
    code?: unknown;
    state?: unknown;
    error?: unknown;
    errorDescription?: unknown;
}
export interface LinearTokens {
    accessToken: string;
    refreshToken: string | null;
    tokenType: string;
    expiresAt: number;
    scope: string;
}
export interface LinearAuthorization extends LinearTokens {
    origin: 'desktop' | 'web';
    brokerReceipt?: BrokerReceipt;
}
export declare function startAuthorization({ origin }?: {
    origin?: string;
}): Promise<{
    authorizationUrl: string;
    expiresIn: number;
    scope: string;
}>;
export declare function completeAuthorizationBroker(receipt: BrokerReceipt | null | undefined): Promise<boolean>;
export declare function pollAuthorizationBroker(): Promise<LinearAuthorization | null>;
export declare function consumeAuthorizationCallback({ code, state, error, errorDescription }: AuthorizationCallback): Promise<LinearAuthorization>;
export declare function refreshAccessToken(refreshToken: string | null | undefined): Promise<LinearTokens>;
export declare function revokeToken(token: string | null | undefined, tokenTypeHint?: string): Promise<boolean>;
export declare function clearPendingAuthorizationsForTests(): void;
export {};

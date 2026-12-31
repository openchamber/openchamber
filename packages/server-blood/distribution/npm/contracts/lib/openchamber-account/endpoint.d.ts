export declare const ACCOUNTS_LAUNCHED = false;
export declare const PRODUCTION_ACCOUNT_API_URL = "https://api.openchamber.dev";
export declare const ACCOUNT_API_URL_ENV = "OPENCHAMBER_ACCOUNT_API_URL";
export declare const ACCOUNT_RELAY_URL_ENV = "OPENCHAMBER_ACCOUNT_RELAY_URL";
export declare const resolveAccountApiUrl: (env: Record<string, string | undefined>) => string | null;
export declare const accountsEnabled: (env?: Record<string, string | undefined>) => boolean;
export declare const resolveAccountRelayUrl: (apiUrl: string, env: Record<string, string | undefined>) => string | null;

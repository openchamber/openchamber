import type { Request } from '../shared/http-contracts.js';
export declare const createPairingTransports: (effectiveBindHost: string, getActivePort: () => number, relayBlockedByEnterprise: () => boolean) => {
    resolvePairingTransports: (req: Request) => {
        local: string;
        lan: string;
        relayAvailable: boolean;
    };
    resolveDirectLanUrls: (req: Request | null) => string[];
};

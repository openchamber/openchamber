import type { Application, Request } from '../shared/http-contracts.js';
export interface HealthRouteDependencies {
    app: Application;
    getHealthSnapshot: () => object;
    resolveServerId: () => Promise<string | null>;
    openchamberVersion: string;
    runtimeName: string;
    compatibility?: object;
    getCompatibility?: () => object | Promise<object>;
    isLocalPeer: (req: Request) => boolean;
}
export declare const summarizeStartError: (message: string | null) => string | null;
export declare const registerHealthRoute: ({ app, getHealthSnapshot, resolveServerId, openchamberVersion, runtimeName, compatibility, getCompatibility, isLocalPeer }: HealthRouteDependencies) => void;

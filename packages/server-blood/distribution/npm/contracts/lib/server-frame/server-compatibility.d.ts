import { type OpenCodeCapabilitySnapshot } from '../opencode/server-capabilities.js';
export interface ServerCompatibilityPayload {
    apiVersion: 1;
    minClientApiVersion: 1;
    capabilities: string[];
    pendingCapabilities: string[];
}
export declare const serverCompatibility: (openCodeSnapshot: OpenCodeCapabilitySnapshot, readUpstreamSupport?: () => Promise<boolean | undefined>) => Promise<ServerCompatibilityPayload>;

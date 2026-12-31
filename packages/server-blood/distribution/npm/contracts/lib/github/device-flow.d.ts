import type { GitHubEnvelope } from './contracts.js';
interface RequestOptions {
    fetch?: typeof fetch | undefined;
    timeoutMs?: number | undefined;
}
interface DeviceGrant extends GitHubEnvelope {
    device_code: string;
    user_code: string;
    verification_uri: string;
    expires_in: number;
    interval: number;
}
export declare function startDeviceFlow({ clientId, scope, fetch: fetchImpl, timeoutMs }: RequestOptions & {
    clientId: string;
    scope: string;
}): Promise<DeviceGrant>;
export declare function exchangeDeviceCode({ clientId, deviceCode, fetch: fetchImpl, timeoutMs }: RequestOptions & {
    clientId: string;
    deviceCode: string;
}): Promise<unknown>;
export {};

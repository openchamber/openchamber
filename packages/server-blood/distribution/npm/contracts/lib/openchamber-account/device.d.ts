import type { DeviceInfo } from './api-client.js';
export declare const accountDeviceInfo: ({ appVersion, env, hostname, platform }: {
    appVersion: string;
    env?: NodeJS.ProcessEnv;
    hostname?: string;
    platform?: NodeJS.Platform;
}) => Omit<DeviceInfo, 'installId'>;

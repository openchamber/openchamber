import type { spawn as nodeSpawn } from 'node:child_process';
import type { IncomingMessage } from 'node:http';
import type { DevServerExclusions, DevServerListener } from './parse.js';
import type { DevServerPageProbe, DevServerPageProber } from './page-probe.js';
export interface DevServer extends DevServerListener {
    url: string;
}
type ScanFailure = {
    ok: false;
    reason: 'netstat-unavailable' | 'no-listener-source';
};
export type DevServerDiscoveryResult = {
    ok: true;
    servers: DevServer[];
} | ScanFailure;
type DiscoverOptions = Pick<DevServerExclusions, 'ownPorts'>;
export interface DevServerScannerOptions {
    spawn: typeof nodeSpawn;
    platform: NodeJS.Platform;
    readFile?: (path: string, encoding: 'utf8') => Promise<string>;
}
export interface DevServerScanner {
    discover: (options?: DiscoverOptions) => Promise<DevServerDiscoveryResult>;
}
export interface DevServerRouteOptions {
    scanner: DevServerScanner;
    getOwnPorts: () => number[];
    pageProber?: DevServerPageProber;
}
type DevServerWithPage = DevServer & {
    page?: DevServerPageProbe;
};
interface DevServerResponse {
    status: (code: number) => DevServerResponse;
    json: (body: {
        servers: DevServerWithPage[];
    } | {
        error: unknown;
        reason?: ScanFailure['reason'];
    }) => void;
}
export interface DevServerRouteApp {
    get: (path: string, handler: (req: IncomingMessage, res: DevServerResponse) => Promise<void>) => void;
}
export declare const createDevServerScanner: ({ spawn, platform, readFile }: DevServerScannerOptions) => DevServerScanner;
export declare function registerDevServerRoutes(app: DevServerRouteApp, { scanner, getOwnPorts, pageProber, }: DevServerRouteOptions): void;
export {};

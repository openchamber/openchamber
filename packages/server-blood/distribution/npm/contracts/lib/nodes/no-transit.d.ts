import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import type { RequestHandler } from '../shared/http-contracts.js';
import type { HubCandidate } from '../upstreams/own-origin.js';
export declare const NO_TRANSIT: {
    status: number;
    code: string;
    message: string;
};
type UpgradeListener = (req: IncomingMessage, socket: Duplex, head: Buffer) => void;
type DirectoryRequest = Pick<IncomingMessage, 'headers'> & Partial<Pick<IncomingMessage, 'rawHeaders'>>;
export declare const namesAnotherUpstream: (req: DirectoryRequest, url: URL) => boolean;
export declare const skipRemotesForHub: (remotes: RequestHandler) => RequestHandler;
export declare function createNoTransitGuard({ hubOfToken, hubOfUrlToken, marksHub }: {
    hubOfToken: (token: string, req: HubCandidate) => Promise<{
        hubServerId: string | null;
    } | null>;
    hubOfUrlToken?: (req: IncomingMessage) => {
        hubServerId: string | null;
    } | null;
    marksHub?: (method: string, pathname: string) => boolean;
}): {
    middleware: RequestHandler;
    guardUpgrade: (inner: UpgradeListener) => UpgradeListener;
    identify: (req: HubCandidate) => Promise<boolean>;
};
export {};

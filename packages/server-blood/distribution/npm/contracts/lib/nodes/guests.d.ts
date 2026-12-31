import type { Application, ExpressFactory, Request, Response } from '../shared/http-contracts.js';
import type { NodesHost } from './host.js';
export declare const GUEST_ID: RegExp;
export declare function registerNodeGuestRoutes(app: Application, { express, getHost, blockedMessage, isHubCaller, fail }: {
    express: ExpressFactory;
    getHost: () => NodesHost | null;
    blockedMessage: string;
    isHubCaller: (req: Request) => Promise<boolean>;
    fail: (res: Response, error: Error) => void;
}): void;

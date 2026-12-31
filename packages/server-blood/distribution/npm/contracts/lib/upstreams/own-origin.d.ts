import type { IncomingHttpHeaders } from 'node:http';
import type { Request, Response } from '../shared/http-contracts.js';
export declare const OWN_ORIGIN = "own";
export type HubCandidate = object & {
    headers: IncomingHttpHeaders;
};
export declare const markHubRequest: (req: HubCandidate, hubServerId: string | null) => void;
export declare const setHubIdentifier: (identify: ((req: HubCandidate) => Promise<boolean>) | null) => void;
export declare const hubServerIdOfRequest: (req: Request) => string | null;
export declare const isHubRequest: (req: HubCandidate) => boolean;
type OriginRequest = object & {
    url?: string | undefined;
    originalUrl?: string | undefined;
};
export declare const isOwnOriginRequest: (req: OriginRequest) => boolean;
export declare const markOwnOriginClient: (res: Response) => void;
export declare const isOwnOriginClient: <Client>(client: Client) => boolean;
export declare const withoutOwnOriginQuery: (requestUrl: string) => string;
export declare const wantsOwnState: (req: HubCandidate & OriginRequest) => Promise<boolean>;
export {};

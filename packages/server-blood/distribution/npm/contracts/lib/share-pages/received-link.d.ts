import type { ShareRelaySettings } from './contracts.js';
import type { Request } from '../shared/http-contracts.js';
export declare const PUBLIC_SHARE_ORIGIN = "https://share.openchamber.dev";
export declare const allowedReceiveBases: (settings: ShareRelaySettings | null | undefined) => string[];
export declare class ShareLinkError extends Error {
    code: 'invalid_link' | 'link_not_allowed';
    constructor(message: string, code: ShareLinkError['code']);
}
export declare const parseShareLink: (raw: Request['body'], allowedBases: string[]) => {
    base: string;
    shareId: string;
    linkKey: string;
    host: string;
};

import type { IncomingHttpHeaders } from 'node:http';
export interface SessionCookieRequest {
    headers?: IncomingHttpHeaders;
}
export declare const SESSION_COOKIE_BASE = "oc_ui_session";
export declare const sessionCookieNameForRequest: (req: SessionCookieRequest | null | undefined, base?: string) => string;

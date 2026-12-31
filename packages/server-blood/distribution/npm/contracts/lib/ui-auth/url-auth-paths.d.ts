import type { IncomingMessage } from 'node:http';
import type { Request } from '../shared/http-contracts.js';
type PathRequest = Pick<IncomingMessage, 'headers' | 'method' | 'url'> & Partial<Pick<Request, 'originalUrl' | 'baseUrl' | 'path'>>;
export interface UrlAuthScope {
    kind: 'guest';
    id: string;
}
export declare const canUseUrlAuthTokenForRequest: (req: PathRequest, scope?: UrlAuthScope | null) => boolean;
export {};

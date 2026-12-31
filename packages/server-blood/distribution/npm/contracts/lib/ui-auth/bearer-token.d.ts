import type { Request } from '../shared/http-contracts.js';
export declare const getBearerTokenFromRequest: (req: Partial<Pick<Request, 'headers'>> | null | undefined) => string | null;

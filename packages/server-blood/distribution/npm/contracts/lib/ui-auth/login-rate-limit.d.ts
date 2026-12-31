import type { Request, Response } from '../shared/http-contracts.js';
export declare const recordFailedAttempt: (req: Request) => Promise<void>;
export declare const clearRateLimit: (req: Request) => Promise<void>;
export declare const startRateLimitCleanup: () => void;
export declare const admitLoginAttempt: (req: Request, res: Response) => Promise<boolean>;
export declare const disposeLoginRateLimit: () => void;

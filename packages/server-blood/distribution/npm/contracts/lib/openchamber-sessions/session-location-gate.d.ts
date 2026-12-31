import type { NextFunction, Request, Response } from '../shared/http-contracts.js';
export declare const holdSessionLocation: (sessionId: string) => Promise<() => void>;
export declare const withSessionLocation: <Result>(sessionId: string, work: () => Promise<Result>) => Promise<Result>;
export declare const holdSessionLocationDuringMove: (req: Request, res: Response, next: NextFunction) => Promise<void>;

import type { NextFunction, Request, Response } from '../shared/http-contracts.js';
import type { OpenCodeLifecycleState } from './lifecycle.js';
type ReadinessState = Pick<OpenCodeLifecycleState, 'openCodePort' | 'isOpenCodeReady' | 'openCodeNotReadySince' | 'isRestartingOpenCode'>;
export declare const createReadinessHold: ({ getRuntime, readyGraceMs }: {
    getRuntime: () => ReadinessState;
    readyGraceMs: number;
}) => (req: Request, res: Response, next: NextFunction) => Promise<void>;
export {};

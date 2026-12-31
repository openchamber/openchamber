import type { Socket } from 'node:net';
import type { Request, Response } from '../shared/http-contracts.js';
type PromptRequest = Pick<Request, 'method' | 'originalUrl'>;
export declare const markHeldPrompt: (req: PromptRequest, res: Response) => Response;
export declare const markRefusedPrompt: (req: PromptRequest, res: Response | Socket, failureClass: string | undefined) => Response | Socket;
export {};

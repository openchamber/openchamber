import type { createChatReplies } from '../session-lead/chat-replies.js';
import type { Application, Request, Response, NextFunction } from '../shared/http-contracts.js';
export type ChatReplies = Pick<ReturnType<typeof createChatReplies>, 'has' | 'page' | 'get'>;
interface MessageResponse {
    upstream: {
        status: number;
        headers: Headers;
        ok: boolean;
    };
    contentType: string;
    isJson: boolean;
    parseError?: unknown;
    bodyText: string;
    payload: unknown;
}
interface MessageRoutes {
    chatReplies: ChatReplies | undefined;
    timeoutMs: number;
    getRequestUpstreamPath: (req: Request) => Promise<string>;
    fetchSessionListPayload: (path: string, options: {
        req: Request;
        signal: AbortSignal;
    }) => Promise<MessageResponse>;
    sessionReadFailed: <Failure>(req: Request, res: Response, next: NextFunction, operation: string, error: Failure) => void;
}
export declare function registerMessageRoutes(app: Application, { chatReplies, timeoutMs, getRequestUpstreamPath, fetchSessionListPayload, sessionReadFailed, }: MessageRoutes): void;
export {};

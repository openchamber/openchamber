import { applyForwardProxyResponseHeaders } from '../../proxy-headers.js';
import type { createChatReplies } from '../session-lead/chat-replies.js';
import type { Application, Request, Response, NextFunction } from '../shared/http-contracts.js';
import { isRecord, isString } from '../shared/object-guards.js';
import { PART_SHELLS_HEADER, parsePartShellsHeader, shellMessagePage } from './message-shells.js';
import { createUpstreamReadSignal } from './upstream-read-signal.js';

export type ChatReplies = Pick<ReturnType<typeof createChatReplies>, 'has' | 'page' | 'get'>;

interface MessageResponse {
  upstream: { status: number; headers: Headers; ok: boolean };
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
  fetchSessionListPayload: (path: string, options: { req: Request; signal: AbortSignal }) => Promise<MessageResponse>;
  sessionReadFailed: <Failure>(req: Request, res: Response, next: NextFunction, operation: string, error: Failure) => void;
}

export function registerMessageRoutes(app: Application, {
  chatReplies, timeoutMs, getRequestUpstreamPath, fetchSessionListPayload, sessionReadFailed,
}: MessageRoutes) {
  app.get('/api/session/:sessionID/message/:messageID', (req, res, next) => {
    const { sessionID, messageID } = req.params;
    if (!isString(sessionID) || !isString(messageID) || !messageID.includes('_published_')) return next();
    const message = chatReplies?.get(sessionID, messageID);
    if (!message) return next();
    res.json({ data: message });
  });

  app.get('/api/session/:sessionID/message', async function forwardMessageListRequest(req, res, next) {
    const keepWhole = parsePartShellsHeader(req.get(PART_SHELLS_HEADER));
    const owner = req.params?.sessionID;
    const replies = isString(owner) && chatReplies?.has(owner) ? chatReplies : undefined;
    if (!keepWhole && !replies) return next();
    try {
      const signal = createUpstreamReadSignal({ res, timeoutMs });
      const upstreamPath = await getRequestUpstreamPath(req);
      const result = await fetchSessionListPayload(upstreamPath, { req, signal });
      res.status(result.upstream.status);
      applyForwardProxyResponseHeaders(result.upstream.headers, res);
      res.setHeader('content-type', result.contentType);
      if (!result.isJson || result.parseError || !result.upstream.ok) {
        res.end(result.bodyText);
        return;
      }
      const page = keepWhole ? shellMessagePage(result.payload, keepWhole, req.query) : result.payload;
      res.json(replies && isString(owner) && isRecord(page) && Array.isArray(page.data)
        ? replies.page(owner, { ...page, data: page.data }, req.query) : page);
    } catch (error) {
      sessionReadFailed(req, res, next, 'forwardMessageListRequest', error);
    }
  });
}

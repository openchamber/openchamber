import { binding } from '../../native.js';
import { applyForwardProxyResponseHeaders } from '../../proxy-headers.js';
import { isRecord } from '../shared/object-guards.js';
import { PART_SHELLS_HEADER, parsePartShellsHeader, shellMessagePage } from './message-shells.js';
import { createUpstreamReadSignal } from './upstream-read-signal.js';
import type * as API from '../../../contracts/lib/opencode/message-routes.js';
export type * from '../../../contracts/lib/opencode/message-routes.js';

const reply = binding<{
  (replies: API.ChatReplies | undefined, owner: unknown): API.ChatReplies | undefined;
  (replies: API.ChatReplies | undefined, owner: unknown, id: string): ReturnType<API.ChatReplies['get']>;
}>('core.messageReply');
export const registerMessageRoutes: typeof API.registerMessageRoutes = (app, api) => {
  app.get('/api/session/:sessionID/message/:messageID', (req, res, next) => {
    const { sessionID, messageID } = req.params;
    const data = typeof messageID === 'string' && reply(api.chatReplies, sessionID, messageID);
    if (!data) return next();
    res.json({ data });
  });
  app.get('/api/session/:sessionID/message', async (req, res, next) => {
    const whole = parsePartShellsHeader(req.get(PART_SHELLS_HEADER));
    const owner = req.params?.sessionID;
    const replies = reply(api.chatReplies, owner);
    if (!whole && !replies) return next();
    try {
      const signal = createUpstreamReadSignal({ res, timeoutMs: api.timeoutMs });
      const path = await api.getRequestUpstreamPath(req);
      const result = await api.fetchSessionListPayload(path, { req, signal });
      res.status(result.upstream.status);
      applyForwardProxyResponseHeaders(result.upstream.headers, res);
      res.setHeader('content-type', result.contentType);
      if (!result.isJson || result.parseError || !result.upstream.ok) {
        res.end(result.bodyText);
        return;
      }
      const page = whole ? shellMessagePage(result.payload, whole, req.query) : result.payload;
      res.json(replies && typeof owner === 'string' && isRecord(page) && Array.isArray(page.data)
        ? replies.page(owner, { ...page, data: page.data }, req.query) : page);
    } catch (error) {
      api.sessionReadFailed(req, res, next, 'forwardMessageListRequest', error);
    }
  });
};

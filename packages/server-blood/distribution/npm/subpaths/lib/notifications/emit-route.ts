import { z } from 'zod';
import { binding } from '../../native.js';
import { hasErrorMessage } from './inputs.js';
import type { createPluginNotificationEmitter as Factory, registerNotificationEmitRoutes as Register } from '../../../contracts/lib/notifications/emit-route.js';
import type { RequestHandler } from '../shared/http-contracts.js';

export const NOTIFICATION_EMIT_PATH = '/api/notifications/emit';
const text = (max: number) => z.string().trim().min(1).max(max).optional();
const schema = z.object({
  title: text(120), body: text(500), tag: text(128), sessionId: text(128), directory: text(4096), showWhenFocused: z.boolean().optional(),
}).refine(value => value.title || value.body, 'title or body required');
type Options = Parameters<typeof Factory>[0];
const reserve = binding<(window: { start: number; count: number }, at: number) => number>('account.noticeSlot');
const deliver = binding<(notice: z.infer<typeof schema>, settings: Awaited<ReturnType<Options['readSettingsFromDiskMigrated']>>,
  push: Options['pushPluginNotification'], warn: (error: unknown) => void, desktop: Options['emitDesktopNotification'],
  broadcast: Options['broadcastUiNotification']) => Awaited<ReturnType<ReturnType<typeof Factory>['emit']>>>('account.noticeEmit');
const warn = (error: unknown) => console.warn('[Notification] plugin push failed:', hasErrorMessage(error) ? error.message : error);

export const createPluginNotificationEmitter: typeof Factory = ({
  now = Date.now, readSettingsFromDiskMigrated, pushPluginNotification, emitDesktopNotification, broadcastUiNotification,
}) => {
  const window = { start: 0, count: 0 };
  return {
    async emit(input) {
      const parsed = schema.safeParse(input);
      if (!parsed.success) return { status: 400, body: { error: parsed.error.issues[0]?.message ?? 'invalid notification' } };
      const retryAfter = reserve(window, now());
      if (retryAfter > 0) return { status: 429, retryAfter, body: { error: 'too many notifications' } };
      const settings = await readSettingsFromDiskMigrated();
      return deliver(parsed.data, settings, pushPluginNotification, warn, emitDesktopNotification, broadcastUiNotification);
    },
  };
};

export const registerNotificationEmitRoutes: typeof Register = (app, { express, emitter, isAgentToolRequestAuthorized }) => {
  const parse = express.json({ limit: '16kb' });
  const respond: RequestHandler = async (req, res, next) => {
    try {
      const { retryAfter, status, body } = await emitter.emit(req.body);
      if (retryAfter) res.setHeader('Retry-After', String(retryAfter));
      return res.status(status).json(body);
    } catch (error) { return next(error); }
  };
  return {
    registerPluginRoute() {
      app.post(NOTIFICATION_EMIT_PATH, parse, (req, res, next) => isAgentToolRequestAuthorized(req) ? respond(req, res, next) : next());
    },
    registerApiRoute(auth) {
      if (!auth) throw new TypeError('registerApiRoute needs the API auth middleware');
      app.post(NOTIFICATION_EMIT_PATH, parse, auth, respond);
    },
  };
};

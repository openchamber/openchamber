import { z } from 'zod';
import { binding } from '../../native.js';
import { requestedDirectories } from '../../notification-sources.js';
import { wantsOwnState } from '../upstreams/own-origin.js';
import { isUnderNodesRoot } from '../nodes/paths.js';
import { hasErrorMessage, isString } from './inputs.js';
import type { registerNotificationRoutes as Register } from '../../../contracts/lib/notifications/routes.js';

type Options = Parameters<typeof Register>[1];
type Handler = Parameters<Parameters<typeof Register>[0]['get']>[1];
type Authorized = (token: string, req: Parameters<Handler>[0], res: Parameters<Handler>[1]) => Promise<void>;
const select = binding<<T>(rows: Record<string, T>, own: boolean, selected: Set<string> | null,
  remote: Options['isRemoteSession'], origin: Options['remoteOriginOf']) => Record<string, T>>('account.noticeSessions');
const required = z.string().trim().min(1);
const endpoint = z.object({ endpoint: required });
const optional = z.string().optional().catch(undefined);
const subscription = endpoint.extend({ keys: z.object({ p256dh: required, auth: required }), origin: optional, platform: optional });
const device = z.object({ token: required, platform: optional, environment: optional, pushKey: z.json().optional(), accountDeviceIds: z.json().optional() });
const visibility = z.object({ visible: z.boolean().catch(false), desktopActive: z.boolean().optional().catch(undefined),
  platform: optional, clientId: required.max(128).optional().catch(undefined) });
const invalid = { error: 'Invalid body' };
const missing = { error: 'UI session missing' };
export const NOTIFICATION_SSE_HEARTBEAT_INTERVAL_MS = 20000;

export const registerNotificationRoutes: typeof Register = (app, deps) => {
  const { uiAuthController, getUiSessionTokenFromRequest: tokenOf, ensurePushInitialized, ensureGlobalWatcherStarted,
    isRemoteSession, remoteOriginOf } = deps;
  async function watch() {
    try { await ensureGlobalWatcherStarted?.(); }
    catch (error) { console.warn('[OpenCodeWatcher] lazy start failed:', hasErrorMessage(error) ? error.message ?? error : error); }
  }
  const session = (handler: Authorized, init = false, start = false, stream = false): Handler => async (req, res) => {
    if (init) await ensurePushInitialized();
    if (start) await watch();
    const token = uiAuthController?.ensureSessionToken ? await uiAuthController.ensureSessionToken(req, res) : tokenOf(req);
    if (token) return handler(token, req, res);
    if (!stream) res.status(401).json(missing);
  };
  async function remember(origin: string) {
    if (!/^https?:\/\//.test(origin)) return;
    try {
      let stored = false;
      await deps.updateSettingsFromDisk(current => {
        if (isString(current.publicOrigin) && current.publicOrigin.trim()) return current;
        stored = true;
        return { ...current, publicOrigin: origin };
      });
      if (stored) deps.setPushInitialized(false);
    } catch { return; }
  }
  app.get('/api/push/vapid-public-key', async (_req, res) => {
    try {
      await ensurePushInitialized();
      res.json({ publicKey: (await deps.getOrCreateVapidKeys()).publicKey });
    } catch (error) {
      console.warn('[Push] Failed to load VAPID key:', error);
      res.status(500).json({ error: 'Failed to load push key' });
    }
  });
  app.post('/api/push/subscribe', session(async (token, req, res) => {
    const data = subscription.safeParse(req.body).data;
    if (!data) return res.status(400).json(invalid);
    await remember(data.origin?.trim() ?? '');
    await deps.addOrUpdatePushSubscription(token, { endpoint: data.endpoint, ...data.keys }, req.headers['user-agent'], data.platform);
    res.json({ ok: true });
  }, true, true));
  app.delete('/api/push/subscribe', session(async (token, req, res) => {
    const data = endpoint.safeParse(req.body).data;
    if (!data) return res.status(400).json(invalid);
    await deps.removePushSubscription(token, data.endpoint);
    res.json({ ok: true });
  }, true));
  app.post('/api/push/apns-token', session(async (token, req, res) => {
    const data = device.safeParse(req.body).data;
    if (!data) return res.status(400).json(invalid);
    if (await deps.isLocalOnlyPushRequest(req, token)) return res.json({ ok: true, localOnly: true });
    await deps.addOrUpdateApnsToken?.(token, data.token, req.headers['user-agent'], data.platform === 'android' ? 'android' : 'ios',
      data.environment === 'sandbox' ? 'sandbox' : 'production', data.pushKey, data.accountDeviceIds);
    res.json({ ok: true });
  }, false, true));
  app.get('/api/push/delivery', session(async (token, req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ localOnly: await deps.isLocalOnlyPushRequest(req, token) });
  }));
  app.delete('/api/push/apns-token', session(async (token, req, res) => {
    const data = device.safeParse(req.body).data;
    if (!data) return res.status(400).json(invalid);
    await deps.removeApnsToken?.(token, data.token);
    res.json({ ok: true });
  }));
  app.post('/api/push/visibility', session(async (token, req, res) => {
    const data = visibility.safeParse(req.body).data;
    deps.updateUiVisibility(token, data?.visible === true, data?.platform, data?.clientId, data?.desktopActive);
    res.json({ ok: true });
  }));
  app.get('/api/push/visibility', (req, res) => {
    const token = tokenOf(req);
    if (!token) return res.status(401).json(missing);
    res.json({ ok: true, visible: deps.isUiVisible(token) });
  });
  app.get('/api/notifications/stream', session(async (uiToken, req, res) => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    const clients = deps.getUiNotificationClients();
    clients.add(res);
    let closed = false;
    function cleanup() {
      if (closed) return;
      closed = true;
      clearInterval(timer);
      clients.delete(res);
    }
    const timer = setInterval(() => {
      if (closed || res.writableEnded || res.destroyed) return cleanup();
      try { res.write(':heartbeat\n\n'); res.flush?.(); } catch { cleanup(); }
    }, NOTIFICATION_SSE_HEARTBEAT_INTERVAL_MS);
    req.on('close', cleanup);
    res.on('error', cleanup);
    try {
      deps.writeSseEvent(res, { type: 'openchamber:notification-stream-ready', properties: { uiToken } });
      res.flush?.();
    } catch { cleanup(); }
  }, false, true, true));
  app.get('/api/session-activity', (_req, res) => {
    void watch();
    res.json(deps.getSessionActivitySnapshot());
  });
  app.get('/api/sessions/snapshot', async (_req, res) => {
    await watch();
    res.json({ statusSessions: deps.getSessionStateSnapshot(), serverTime: Date.now() });
  });
  app.get('/api/sessions/status', async (req, res, next) => {
    const url = new URL(req.originalUrl ?? req.url ?? '/', 'http://localhost');
    if (requestedDirectories(req, url).some(isUnderNodesRoot)) return next();
    await watch();
    const own = isRemoteSession !== undefined && await wantsOwnState(req);
    const machines = url.searchParams.get('machines');
    const selected = machines === null ? null : new Set(machines.split(','));
    const filter = <T>(rows: Record<string, T>) => select(rows, own, selected, isRemoteSession, remoteOriginOf);
    res.json({ sessions: filter(deps.getSessionStateSnapshot()), pending: filter(deps.getPendingBlockingRequestsSnapshot?.() ?? {}),
      context: filter(deps.getSessionContextSnapshot?.() ?? {}), complete: deps.isSessionStatusComplete(), serverTime: Date.now() });
  });
  const retired: Handler = (_req, res) => res.status(410).json({ error: 'This OpenChamber route has been retired' });
  app.get('/api/sessions/:id/status', retired);
  for (const action of ['view', 'message-sent']) {
    app.post(`/api/sessions/:id/${action}`, (req, res) => {
      const sessionId = req.params.id;
      deps.clearPendingPushBadge?.();
      if (action === 'view') void deps.clearSessionPushNotifications?.(sessionId, { viewed: true });
      else void deps.clearSessionPushNotifications?.(sessionId);
      res.json({ success: true, sessionId, [action === 'view' ? 'viewed' : 'messageSent']: true });
    });
  }
  app.post('/api/notifications/auto-accept', retired);
};

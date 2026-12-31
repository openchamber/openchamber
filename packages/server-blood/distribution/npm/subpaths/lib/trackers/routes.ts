import express from 'express';
import { binding } from '../../native.js';
import { requestOrigin } from '../guests/routes.js';
import { renderOauthCallbackPage } from '../shared/oauth-callback-page.js';
import { TrackerRouteError, routeError } from './route-error.js';
import { resolveEffectiveSessionOrigin } from './session-origin.js';
import type * as API from '../../../contracts/lib/trackers/routes.js';
import type { Request, RequestHandler } from '../shared/http-contracts.js';
import type { RegisteredTrackerImplementation as Tracker } from './registry.js';
import type { TrackerDescriptor, TrackerImplementation, TrackerSessionStatusInput } from './tracker-contract.js';

type Auth = Required<TrackerImplementation['auth']>;
type Inputs = {
  start: Parameters<Auth['start']>; cancel: Parameters<Auth['cancel']>; token: Parameters<Auth['connectToken']>;
  client: Parameters<Auth['setOAuthClient']>; callback: Parameters<Auth['completeAuthorization']>; activate: [string];
  list: Parameters<TrackerImplementation['list']>; get: [string, string?]; states: [string, string?]; filters: [{ account: string | null }];
  update: Parameters<TrackerImplementation['updateState']>;
  comment: Parameters<NonNullable<TrackerImplementation['comments']>['create']>;
  mapping: Parameters<NonNullable<TrackerImplementation['mapping']>['set']>;
  preferences: Parameters<NonNullable<TrackerImplementation['preferences']>['set']>;
  post: [TrackerSessionStatusInput & { sessionOrigin: string }];
};
type Params = { provider: string };
type Call = Request<unknown, Params>;
type Handler = RequestHandler<unknown, Params>;
type Failure = { status: number; body: { error: string; code?: string } };
const input = binding<<A extends keyof Inputs>(action: A, req: Call, descriptor: TrackerDescriptor, refuse: typeof routeError, origin?: string | null) => Inputs[A]>('trackers.routeInput');
const supports = binding<(action: string, descriptor: TrackerDescriptor, tracker: Tracker) => boolean>('trackers.supports');
const failure = binding<<E>(error: E, known: boolean, action: string, provider: string) => Failure>('trackers.routeFailure');
const providers = binding<(descriptors: readonly TrackerDescriptor[], query: Request['query']) => object>('trackers.providers');
const json = express.json({ limit: '16kb' });

export const registerTrackerRoutes: typeof API.registerTrackerRoutes = (app, { registry, resolvePublicSessionOrigin, getActiveTunnel }) => {
  const serve = <Result>(action: string, label: string, run: (tracker: Tracker, req: Call, descriptor: TrackerDescriptor) => Result): Handler => async (req, res) => {
    const { provider } = req.params;
    try {
      const descriptor = registry.descriptor(provider);
      if (!descriptor) return res.status(404).json({ error: 'Unknown tracker', code: 'UNKNOWN_TRACKER' });
      const tracker = await registry.implementation(descriptor.id);
      if (!tracker) throw new TypeError('Tracker implementation is missing');
      if (!supports(action, descriptor, tracker)) throw routeError(404, 'UNSUPPORTED', 'This tracker does not support this action');
      return res.json(await run(tracker, req, descriptor));
    } catch (error) {
      const { status, body } = failure(error, error instanceof TrackerRouteError, label, provider);
      return res.status(status).json(body);
    }
  };
  const read = <A extends keyof Inputs, Result>(action: A, label: string, run: (tracker: Tracker, ...args: Inputs[A]) => Result) =>
    serve(action, label, (tracker, req, descriptor) =>
      run(tracker, ...input(action, req, descriptor, routeError, action === 'start' ? requestOrigin(req) || null : null)));
  const at = '/api/tracker/:provider';
  app.get('/api/tracker/providers', (req, res) => { res.json(providers(registry.descriptors(), req.query)); });
  app.get(`${at}/auth/status`, serve('status', 'read auth status', (tracker, req) => tracker.auth.status({ origin: requestOrigin(req) || null })));
  app.post(`${at}/auth/start`, json, read('start', 'start authorization', (tracker, value) => tracker.auth.start(value)));
  app.post(`${at}/auth/cancel`, json, read('cancel', 'cancel the sign-in', (tracker, value) => tracker.auth.cancel?.(value)));
  app.post(`${at}/auth/token`, json, read('token', 'connect a token', (tracker, value) => tracker.auth.connectToken?.(value)));
  app.put(`${at}/auth/oauth-client`, json, read('client', 'save the OAuth client', (tracker, value) => tracker.auth.setOAuthClient?.(value)));
  app.get<unknown, Params>(`${at}/oauth/callback`, async (req, res) => {
    const finish = (status: number, title: string, message: string) => {
      res.status(status).type('html').send(renderOauthCallbackPage({ title, message }));
    };
    const { provider } = req.params;
    try {
      const descriptor = registry.descriptor(provider);
      const tracker = descriptor && await registry.implementation(descriptor.id);
      if (!tracker || !(tracker.auth.completeAuthorization instanceof Function)) {
        return finish(404, 'Unknown tracker', 'That tracker is not installed.');
      }
      await tracker.auth.completeAuthorization(...input('callback', req, descriptor, routeError));
      finish(200, 'Connected', 'You can close this tab and return to OpenChamber.');
    } catch (error) {
      const known = error instanceof TrackerRouteError;
      const { status, body } = failure(error, known, 'finish the sign-in', provider);
      const refused = known || status === 400;
      finish(refused ? 400 : 500, 'Could not connect', refused ? body.error : 'The authorization callback failed.');
    }
  });
  app.post(`${at}/auth/activate`, json, read('activate', 'switch account', async (tracker, id) => {
    const status = await tracker.auth.activate(id);
    if (!status) throw routeError(404, 'ACCOUNT_NOT_FOUND', 'Account not found');
    return status;
  }));
  app.delete(`${at}/auth`, serve('disconnect', 'disconnect', tracker => tracker.auth.disconnect()));
  app.get(`${at}/items/list`, read('list', 'list items', (tracker, value) => tracker.list(value)));
  app.get(`${at}/items/get`, read('get', 'load item', (tracker, ...args) => tracker.get(...args)));
  app.post(`${at}/items/update`, json, read('update', 'update item', (tracker, value) => tracker.updateState(value)));
  app.post(`${at}/comments`, json, read('comment', 'post comment', (tracker, value) => tracker.comments?.create(value)));
  app.get(`${at}/states`, read('states', 'load workflow states', (tracker, ...args) => tracker.states(...args)));
  app.get(`${at}/filters`, read('filters', 'load saved filters', (tracker, value) => tracker.filters?.(value)));
  app.get(`${at}/mapping`, serve('mapping', 'load project mapping', tracker => tracker.mapping?.get()));
  app.put(`${at}/mapping`, json, read('mapping', 'save project mapping', (tracker, value) => tracker.mapping?.set(value)));
  app.get(`${at}/preferences`, serve('preferences', 'load preferences', tracker => tracker.preferences?.get()));
  app.put(`${at}/preferences`, json, read('preferences', 'save preferences', (tracker, value) => tracker.preferences?.set(value)));
  app.post(`${at}/session-status`, json, read('post', 'post session status', async (tracker, { sessionOrigin, ...status }) => {
    const origin = status.kind === 'started'
      ? await resolveEffectiveSessionOrigin(sessionOrigin, resolvePublicSessionOrigin, getActiveTunnel) : sessionOrigin;
    return tracker.sessionStatus?.post(origin ? { ...status, sessionOrigin: origin } : status);
  }));
  app.use('/api/tracker', (_req, res) => { res.status(404).json({ error: 'Not found', code: 'NOT_FOUND' }); });
};

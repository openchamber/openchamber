import express from 'express';
import { decodeDirectoryHeader } from '../shared/directory-header.js';
import { hasProperties, isRecord } from '../shared/object-guards.js';
import { isHubRequest } from '../upstreams/own-origin.js';
import { isAutoModel } from './defaults.js';
import type * as API from '../../../contracts/lib/routing/routes.js';
import type { Request, RequestHandler, Response } from '../../../contracts/lib/shared/http-contracts.js';
import type { JsonObject, JsonValue } from '../../../contracts/lib/shared/json-values.js';

type Runtime = Parameters<typeof API.registerRoutingRoutes>[1];
type Body = JsonValue | undefined;
type Handler = RequestHandler<Body, { sessionId: string }>;
const isObject = (value: Body): value is JsonObject => isRecord(value);
const fieldsOf = (value: Body): JsonObject => isObject(value) ? value : {};
function sendError<T>(res: Response, error: T) {
  const fields = hasProperties(error) ? error : undefined;
  const status = Number.isInteger(fields?.status) ? Number(fields?.status) : 500;
  res.status(status).json({ error: fields?.message ?? 'Routing request failed' });
}
export const registerRoutingRoutes: typeof API.registerRoutingRoutes = (app, runtime, machine = false) => {
  const base = machine ? '/api/config/machine-classification' : '/api/routing';
  if (!machine) app.use(base, (req, res, next) => isHubRequest(req) ? res.sendStatus(403) : next());
  type State = Awaited<ReturnType<Runtime['describe']>>;
  function view(state: State) {
    if (!machine) return state;
    let endpoint: State['customEndpoint'] & { urlRedacted?: boolean } | null = state.customEndpoint;
    if (endpoint && new URL(endpoint.url).search) endpoint = { ...endpoint, url: endpoint.url.split('?')[0] ?? '', urlRedacted: true };
    return { ...state, customEndpoint: endpoint, config: null, builtins: [] };
  }
  const answer = <T>(run: (body: JsonObject) => Promise<T>) => async (req: Request<Body>, res: Response) => {
    try { res.json(await run(fieldsOf(req.body))); } catch (error) { sendError(res, error); }
  };
  const change = (run: (body: JsonObject) => Promise<State>) => answer(async body => view(await run(body)));
  const json = (limit: string) => express.json({ limit });
  app.get(base, change(() => runtime.describe()));
  if (!machine) app.put<Body>(base, json('256kb'), answer(({ config }) => runtime.updateConfig(config)));
  app.put<Body>(`${base}/token`, json('16kb'), change(({ token }) => runtime.setToken(token)));
  app.delete(`${base}/token`, change(() => runtime.clearToken()));
  app.put<Body>(`${base}/classifier`, json('4kb'), change(({ source }) => runtime.setClassifierSource(source)));
  app.put<Body>(`${base}/classifier/gemini`, json('16kb'), change(({ key }) => runtime.setGeminiKey(key)));
  app.put<Body>(`${base}/classifier/gemini/model`, json('4kb'), change(({ model }) => runtime.setGeminiModel(model)));
  app.delete(`${base}/classifier/gemini`, change(() => runtime.clearGeminiKey()));
  app.put<Body>(`${base}/classifier/custom`, json('16kb'),
    change(({ url, model, key, format }) => runtime.setCustomEndpoint({ url, model, key, format })));
  app.post<Body>(`${base}/classifier/test`, json('16kb'), answer(async ({ custom, savedCustom }) => {
    const { url, model, key, format } = fieldsOf(custom);
    const draft = custom === undefined || custom === null ? undefined : { url, model, key, format };
    const result = await runtime.testClassifier(draft, machine && savedCustom === true);
    return machine ? { ...result, message: undefined } : result;
  }));
  app.delete(`${base}/classifier/custom`, change(() => runtime.clearCustomEndpoint()));
};
export const registerRoutingPromptRewrite: typeof API.registerRoutingPromptRewrite = (app, runtime) => {
  const parse = express.json({ limit: '50mb' });
  const parsed = (handler: Handler): Handler => (req, res, next) => {
    if (!String(req.headers['content-type'] ?? '').toLowerCase().includes('application/json')) return next();
    parse(req, res, error => { if (error) next(error); else handler(req, res, next); });
  };
  function directoryOf(req: Request<Body>) {
    const query = new URL(req.url, 'http://localhost').searchParams.get('directory');
    if (query) return query;
    const header = req.get('x-opencode-directory');
    return header ? decodeDirectoryHeader(header, req.get('x-opencode-directory-encoding')) : undefined;
  }
  app.post('/api/session', parsed((req, _res, next) => {
    if (isObject(req.body) && isAutoModel(req.body.model)) delete req.body.model;
    next();
  }));
  app.post('/api/session/:sessionId/model', parsed((req, res, next) => {
    const directory = directoryOf(req);
    if (runtime.noteModelSelection(req.params.sessionId, fieldsOf(req.body).model, directory)) return res.status(204).end();
    next();
  }));
  const send = parsed((req, res, next) => {
    const { sessionId } = req.params;
    const directory = directoryOf(req);
    runtime.routeSend({ sessionId, directory, body: req.body }).then(() => next()).catch(error => sendError(res, error));
  });
  const paths = ['prompt', 'command', 'form/:formId/reply'].map(route => `/api/session/:sessionId/${route}`);
  const routed: Handler = (req, res, next) => runtime.isAutoSession(req.params.sessionId) ? send(req, res, next) : next();
  app.post(paths, routed);
};

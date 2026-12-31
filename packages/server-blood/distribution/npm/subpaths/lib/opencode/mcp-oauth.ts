import { setTimeout as sleep } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { allocatePort as allocate, assignmentFile, hostOf, isPortFree as portFree, isSameMachineUrl, loopback,
  type Assignments, type Port } from '../../mcp-callback.js';
import { binding } from '../../native.js';
import { collectForwardProxyHeaders } from '../../proxy-headers.js';
import { requestOrigin } from '../guests/routes.js';
import { registerMachineConfigView } from './machine-config-view.js';
import { registerMachineOAuth } from './machine-oauth.js';
import type * as API from '../../../contracts/lib/opencode/mcp-oauth.js';
import type { Request, Response as Output, NextFunction } from '../shared/http-contracts.js';
import type { McpOAuth } from './config-v2.js';
export type * from '../../../contracts/lib/opencode/mcp-oauth.js';
export { isSameMachineUrl } from '../../mcp-callback.js';

type Dependencies = API.McpOAuthDependencies;
type Entry = NonNullable<ReturnType<Dependencies['getMcpConfig']>>;
type OAuth = McpOAuth | undefined;
type Plan = 'proxy' | 'track' | 'prepare' | 'paste-or-prepare' | 'only-machine' | 'only-relay';
interface Routing { redirectUri: string | undefined; port: Port; written: boolean }
interface Bound { name: string; key: string; integrationID: string; attemptID: string; port: Port; path: string; expires: number }
interface Attempt { url: string; attemptID: string; paste?: boolean; name?: string; metadata?: { source?: string }; time?: { expires?: number } }
interface Ask { req: Request; res: Output; id: string; search: string }
interface Target { name: string; directory: string | null; entry: Entry; origin: string | null }

const owns = binding<(assignments: Assignments, name: string, oauth: OAuth) => boolean>('core.mcpOwns');
const plan = binding<(oauth: OAuth, owned: boolean, relay: boolean, origin: string | null, local: boolean, loopback: boolean) => Plan>('core.mcpPlan');
const reserve = binding<(assignments: Assignments, entries: Entry[], name: string, taken: Set<Port>, current: Port | null) => boolean>('core.mcpPorts');
const assign = binding<(assignments: Assignments, current: Port | null, port: Port, name: string, uri: string) => Assignments>('core.mcpAssign');
const callbackQuery = binding<(from: URLSearchParams, to: URLSearchParams) => string>('core.mcpQuery');
const unwrap = binding<(payload: { data?: Attempt } | null) => Attempt>('core.mcpAttempt');

const update = 'Update OpenCode to 2.2.6 or newer';
const refusals = {
  'only-relay': `MCP sign-in cannot finish over the private relay with this OpenCode version, because the provider has to redirect the browser to an address that reaches OpenChamber directly. ${update}, or open OpenChamber at its LAN or tunnel address and sign in from there.`,
  'only-machine': `MCP sign-in cannot finish here with this OpenCode version, because OpenCode runs on another machine and only that machine can receive the provider's redirect. ${update}, sign in where OpenCode runs, or set this server's oauth.redirect_uri to an address that reaches that machine.`,
};
const refuse = (res: Output, status: number, message: string) => res.status(status).json({ _tag: 'InvalidRequestError', message, kind: 'mcp_oauth' });
const messageOf = <E>(error: E) => (error instanceof Object && 'message' in error ? error.message : undefined) ?? error;
function decode(value: string | string[]) {
  try { return decodeURIComponent(String(value)); } catch { return value; }
}
function headerDirectory(req: Request) {
  const value = req.headers['x-opencode-directory'];
  return value ? decode(value) : null;
}
function browserOrigin(req: Request) {
  try {
    const { protocol, origin } = new URL(String(requestOrigin(req)));
    return protocol === 'http:' || protocol === 'https:' ? origin : null;
  } catch { return null; }
}
async function relay(res: Output, upstream: Response) {
  res.status(upstream.status);
  const type = upstream.headers.get('content-type');
  if (type) res.setHeader('content-type', type);
  return res.send(Buffer.from(await upstream.arrayBuffer()));
}

export const createMcpOAuthSignIn: typeof API.createMcpOAuthSignIn = ({ storePath, buildOpenCodeUrl, getOpenCodeAuthHeaders,
  resolveProjectDirectory, getMcpConfig, listMcpConfigs, updateMcpConfig, allocatePort = allocate, isPortFree = portFree,
  configPickupTimeoutMs = 8000, configPickupRetryMs = 250 }) => {
  const store = assignmentFile(storePath);
  const attempts = new Map<string, Bound>();
  let preparing: Promise<Routing | null | void> = Promise.resolve();

  function call(req: Request, method: string, path: string, body?: string) {
    const headers = collectForwardProxyHeaders(req.headers, getOpenCodeAuthHeaders());
    delete headers['x-opencode-directory-encoding'];
    const directory = headerDirectory(req);
    if (directory) headers['x-opencode-directory'] = encodeURIComponent(String(directory));
    headers['accept-encoding'] = 'identity';
    return fetch(buildOpenCodeUrl(path, ''), { method, headers, body: body ?? null, redirect: 'manual', signal: AbortSignal.timeout(60_000) });
  }
  const connect = ({ id, search }: Pick<Ask, 'id' | 'search'>, attemptID?: string) =>
    `/api/integration/${id}/connect/oauth${attemptID === undefined ? '' : `/${attemptID}`}${search}`;
  const cancel = (req: Request, id: string, attemptID: string, search: string) =>
    call(req, 'DELETE', connect({ id, search }, String(attemptID))).then(() => {}, () => {});
  function prune() {
    for (const [state, { expires }] of attempts) if (expires <= Date.now()) attempts.delete(state);
  }
  async function supersede(req: Request, key: string, search: string) {
    const old = [...attempts].filter(([, attempt]) => attempt.key === key);
    for (const [state] of old) attempts.delete(state);
    await Promise.all(old.map(([, { integrationID, attemptID }]) => cancel(req, integrationID, attemptID, search)));
  }

  async function route({ name, directory, entry, origin }: Target): Promise<Routing | null> {
    const changed = () => !isDeepStrictEqual(getMcpConfig(name, directory), entry);
    if (changed()) return null;
    const assignments = await store.read();
    const redirectUri = `${origin}/api/mcp/oauth/${name}/callback`;
    const oauth = entry.oauth || undefined;
    const current = owns(assignments, name, oauth) ? oauth?.callback_port : null;
    const taken = new Set<Port>();
    const collides = reserve(assignments, listMcpConfigs(directory), name, taken, current);
    for (const attempt of attempts.values()) taken.add(attempt.port);
    if (current !== null) taken.delete(current);
    const keeps = current !== null && !collides && await isPortFree(current);
    const port = keeps ? current : await allocatePort(taken);
    if (changed()) return null;
    if (port === current && redirectUri === oauth?.redirect_uri) return { redirectUri, port, written: false };
    store.write(assign(assignments, current, port, name, redirectUri));
    updateMcpConfig(name, { oauth: { ...oauth, redirect_uri: redirectUri, callback_port: port } }, directory);
    return { redirectUri, port, written: true };
  }
  function prepare(target: Target) {
    const result = preparing.then(() => route(target));
    preparing = result.catch(() => {});
    return result;
  }

  async function startBound(ask: Ask, name: string, key: string, routing: Routing) {
    const { req, res, id, search } = ask;
    const body = JSON.stringify(req.body ?? {});
    const deadline = Date.now() + configPickupTimeoutMs;
    for (let delay = configPickupRetryMs; ; delay *= 2) {
      const upstream = await call(req, 'POST', connect(ask), body);
      const retry = Date.now() < deadline;
      if (!upstream.ok) {
        if (!routing.written || !retry) return relay(res, upstream);
        await sleep(delay);
        continue;
      }
      const payload = await upstream.json();
      const attempt = unwrap(payload);
      const { searchParams } = new URL(String(attempt.url));
      if (searchParams.get('redirect_uri') !== routing.redirectUri) {
        await cancel(req, id, attempt.attemptID, search);
        if (!retry) return refuse(res, 503, 'OpenCode has not picked up the sign-in address for this MCP server yet, so the sign-in did not start. Try again in a moment.');
        await sleep(delay);
        continue;
      }
      const { attemptID, time } = attempt;
const state = searchParams.get('state');
      if (!state) {
        await cancel(req, id, attemptID, search);
        return refuse(res, 502, 'OpenCode started the sign-in without a state value, so its callback could not be verified.');
      }
      const expires = Number.isFinite(time?.expires) ? Number(time?.expires) : Date.now() + 600_000;
      attempts.set(state, { name, key, integrationID: id, attemptID, port: routing.port, path: new URL(String(routing.redirectUri)).pathname, expires });
      return res.status(upstream.status).json(payload);
    }
  }
  async function startPaste(ask: Ask, refusal: string | null) {
    const { req, res, id, search } = ask;
    const upstream = await call(req, 'POST', connect(ask), JSON.stringify(req.body ?? {}));
    if (!upstream.ok) return relay(res, upstream);
    const payload = await upstream.json();
    const attempt: Attempt | null = unwrap(payload);
    if (attempt?.paste === true) return res.status(upstream.status).json(payload);
    if (attempt?.attemptID) await cancel(req, id, attempt.attemptID, search);
    return refusal ? refuse(res, 400, refusal) : null;
  }

  async function start(req: Request, res: Output, next: NextFunction, readBody: API.McpOAuthBodyReader['readBody']) {
    const id = String(req.params.integrationID);
    if (!id.startsWith('mcp_')) return next();
    try {
      await readBody(req, res);
      const { search, searchParams } = new URL(req.originalUrl, 'http://localhost');
      const ask = { req, res, id, search };
      const upstream = await call(req, 'GET', `/api/integration/${id}${search}`);
      if (!upstream.ok) return relay(res, upstream);
      const integration: Attempt | null = unwrap(await upstream.json());
      const name = integration?.metadata?.source === 'mcp' && integration.name;
      if (!name || String(name) !== name) return next();
      const named = searchParams.get('location[directory]') || headerDirectory(req);
      const { directory = null, error } = await resolveProjectDirectory({
        get: header => header === 'x-opencode-directory' ? named : null, query: {},
      });
      if (named && error) return refuse(res, 400, error);
      const key = `${directory}\0${name}`;
      for (let round = 0; round < 3; round++) {
        const entry = getMcpConfig(name, directory);
        if (entry?.type !== 'remote' || entry.oauth === false) return next();
        const { oauth } = entry;
        const origin = browserOrigin(req);
        const step = plan(oauth, owns(await store.read(), name, oauth), Boolean(req.headers['x-openchamber-relay-connection']), origin,
          isSameMachineUrl(buildOpenCodeUrl('/', '')), Boolean(origin) && loopback(hostOf(String(origin))));
        if (step === 'proxy') return next();
        if (step === 'only-machine' || step === 'only-relay') return await startPaste(ask, refusals[step]);
        if (step === 'paste-or-prepare') {
          const sent = await startPaste(ask, null);
          if (sent) return sent;
        }
        prune();
        await supersede(req, key, search);
        const routing = step === 'track' ? { redirectUri: oauth?.redirect_uri, port: oauth?.callback_port, written: false }
          : await prepare({ name, directory, entry, origin });
        if (routing) return await startBound(ask, name, key, routing);
      }
      return refuse(res, 503, "This MCP server's config kept changing while the sign-in was being prepared, so the sign-in did not start. Try again in a moment.");
    } catch (error) {
      console.error(`[mcp-oauth] sign-in start failed: ${messageOf(error)}`);
      if (!res.headersSent) return refuse(res, 502, 'OpenChamber could not prepare this MCP sign-in. Check the server log and try again.');
    }
  }
  function claim(name: string | undefined, state: string | null) {
    prune();
    const attempt = attempts.get(state ?? '');
    if (!state || attempt?.name !== name) return null;
    attempts.delete(state);
    return attempt;
  }

  return {
    registerCallbackRoute: app => {
      app.get('/api/mcp/oauth/:name/callback', async (req, res) => {
        const { searchParams } = new URL(req.originalUrl || req.url || '', 'http://127.0.0.1');
        const attempt = claim(req.params.name, searchParams.get('state'));
        if (!attempt) {
          return res.status(400).type('text/plain').send("OpenChamber cannot finish this sign-in from here. If OpenChamber is still waiting for it, copy this page's address and paste it there. Otherwise start the sign-in again from the server's page in OpenChamber.");
        }
        try {
          return await relay(res, await fetch(`http://127.0.0.1:${attempt.port}${attempt.path}?${callbackQuery(searchParams, new URLSearchParams())}`, {
            redirect: 'manual', signal: AbortSignal.timeout(10_000),
          }));
        } catch {
          return res.status(502).type('text/plain').send("The sign-in could not reach the local callback listener, which usually means OpenCode stopped or the sign-in already ended. Start the sign-in again from the server's page in OpenChamber.");
        }
      });
    },
    registerStartRoutes: (app, { readBody }) => {
      registerMachineOAuth(app, { readBody }, call, () => isSameMachineUrl(buildOpenCodeUrl('/', '')));
      registerMachineConfigView(app, call);
      app.post('/api/integration/:integrationID/connect/oauth', async (req, res, next) => { await start(req, res, next, readBody); });
      app.delete('/api/integration/:integrationID/connect/oauth/:attemptID', (req, _res, next) => {
        for (const [state, { attemptID }] of attempts) if (attemptID === req.params.attemptID) attempts.delete(state);
        next();
      });
    },
  };
};

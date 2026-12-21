import { z } from 'zod';
import { createHash } from 'node:crypto';
import { isHubRequest } from '../upstreams/own-origin.js';
import type { Application, Request } from '../shared/http-contracts.js';
import type { McpOAuthBodyReader } from './mcp-oauth.js';

const startResult = z.object({ data: z.object({
  mode: z.string(), url: z.string(), attemptID: z.string(), time: z.object({ expires: z.number() }),
}) });
const pendingResult = z.object({ data: z.object({ status: z.literal('pending') }) });
const input = z.object({ code: z.string().max(16_384) });
const loopback = new Set(['localhost', '127.0.0.1', '[::1]']);

function callbackOf(authorization: URL) {
  const address = authorization.searchParams.get('redirect_uri');
  const target = address && URL.parse(address);
  if (!target || !loopback.has(target.hostname) || target.protocol !== 'http:' || !target.port
    || target.username || target.password || target.hash) return null;
  return target;
}

type CallOpenCode = (req: Request, method: string, path: string, body?: string) => Promise<Response>;

export function registerMachineOAuth(app: Application, { readBody }: McpOAuthBodyReader, callOpenCode: CallOpenCode, localOpenCode: () => boolean) {
  const attempts = new Map<string, { target: URL; state: string | null; expires: number }>();
  const keyOf = (req: Request, id: string) => JSON.stringify([
    createHash('sha256').update(req.headers.authorization ?? '').digest('hex'),
    req.headers['x-opencode-directory'] ?? req.query.directory ?? '', req.params.integrationID, id,
  ]);
  const base = '/api/integration/:integrationID/connect/oauth';
  app.post(base, async (req, res, next) => {
    if (!isHubRequest(req) || req.params.integrationID?.startsWith('mcp_')) return next();
    try {
      if (!localOpenCode()) return next();
      await readBody(req, res);
      const upstream = await callOpenCode(req, 'POST', req.originalUrl, JSON.stringify(req.body ?? {}));
      if (!upstream.ok) return res.status(upstream.status).json({ error: 'Sign-in could not start.' });
      const body = await upstream.json();
      const result = startResult.safeParse(body);
      if (result.success && result.data.data.mode === 'auto') {
        const { url, attemptID, time } = result.data.data;
        const authorization = URL.parse(url);
        const callback = authorization && callbackOf(authorization);
        const now = Date.now();
        for (const [key, attempt] of attempts) if (attempt.expires <= now) attempts.delete(key);
        if (callback && authorization && attempts.size < 256 && time.expires > now) {
          attempts.set(keyOf(req, attemptID), { target: callback, state: authorization.searchParams.get('state'), expires: Math.min(time.expires, now + 600_000) });
          return res.set('Cache-Control', 'no-store').json({ ...body, data: { ...body.data, paste: true, machineCallback: true } });
        }
      }
      return res.set('Cache-Control', 'no-store').json(body);
    } catch {
      return res.status(502).json({ error: 'Sign-in could not start.' });
    }
  });

  app.delete(`${base}/:attemptID`, (req, _res, next) => {
    if (req.params.attemptID) attempts.delete(keyOf(req, req.params.attemptID));
    next();
  });
  app.post(`${base}/:attemptID/callback`, async (req, res) => {
    if (!req.params.attemptID) return res.sendStatus(400);
    const key = keyOf(req, req.params.attemptID);
    const attempt = attempts.get(key);
    if (!attempt || !isHubRequest(req)) return res.sendStatus(410);
    try {
      if (!localOpenCode()) return res.sendStatus(410);
      const data = input.safeParse(await readBody(req, res));
      const address = data.success ? URL.parse(data.data.code) : null;
      if (!address || address.username || address.password || address.hash
        || address.origin !== attempt.target.origin || address.pathname !== attempt.target.pathname
        || address.searchParams.getAll('code').length !== 1 || !address.searchParams.get('code')
        || address.searchParams.getAll('state').length > 1 || address.searchParams.get('state') !== attempt.state
        || [...attempt.target.searchParams].some(([name, value]) => address.searchParams.get(name) !== value)) {
        return res.status(400).json({ error: 'The address does not match this sign-in.' });
      }
      if (!attempts.delete(key) || attempt.expires <= Date.now()) return res.sendStatus(410);
      const statusUrl = new URL(req.originalUrl, 'http://localhost');
      const status = await callOpenCode(req, 'GET', statusUrl.pathname.replace(/\/callback$/, '') + statusUrl.search);
      if (!status.ok || !pendingResult.safeParse(await status.json()).success) return res.sendStatus(410);
      const response = await fetch(address, { redirect: 'manual', signal: AbortSignal.timeout(5_000) });
      await response.body?.cancel();
      return res.status(response.ok ? 204 : 502).end();
    } catch {
      return res.status(502).json({ error: 'The callback could not reach this sign-in.' });
    }
  });
}

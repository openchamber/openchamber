import { z } from 'zod';
import { createHash } from 'node:crypto';
import { binding } from '../../native.js';
import { isHubRequest } from '../upstreams/own-origin.js';
import type { Request } from '../shared/http-contracts.js';
import type * as API from '../../../contracts/lib/opencode/machine-oauth.js';

const startResult = z.object({ data: z.object({
  mode: z.string(), url: z.string(), attemptID: z.string(), time: z.object({ expires: z.number() }),
}) });
const pendingResult = z.object({ data: z.object({ status: z.literal('pending') }) });
const input = z.object({ code: z.string().max(16_384) });
type Attempt = { target: URL; state: string | null; expires: number };
const begin = binding<(attempts: Map<string, Attempt>, key: string, data: z.infer<typeof startResult>['data']) => boolean>('models.oauthBegin');
const consume = binding<(attempts: Map<string, Attempt>, key: string, attempt: Attempt, address: URL | null) => 204 | 400 | 410>('models.oauthConsume');
const base = '/api/integration/:integrationID/connect/oauth';
const keyOf = (req: Request, id: string) => JSON.stringify([
  createHash('sha256').update(req.headers.authorization ?? '').digest('hex'),
  req.headers['x-opencode-directory'] ?? req.query.directory ?? '', req.params.integrationID, id,
]);
export const registerMachineOAuth: typeof API.registerMachineOAuth = (app, { readBody }, callOpenCode, localOpenCode) => {
  const attempts = new Map<string, Attempt>();
  app.post(base, async (req, res, next) => {
    if (!isHubRequest(req) || req.params.integrationID?.startsWith('mcp_')) return next();
    try {
      if (!localOpenCode()) return next();
      await readBody(req, res);
      const upstream = await callOpenCode(req, 'POST', req.originalUrl, JSON.stringify(req.body ?? {}));
      if (!upstream.ok) return res.status(upstream.status).json({ error: 'Sign-in could not start.' });
      const body = await upstream.json();
      const data = startResult.safeParse(body).data?.data;
      const paste = data && begin(attempts, keyOf(req, data.attemptID), data);
      return res.set('Cache-Control', 'no-store').json(paste ? { ...body, data: { ...body.data, paste: true, machineCallback: true } } : body);
    } catch { return res.status(502).json({ error: 'Sign-in could not start.' }); }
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
      const data = input.safeParse(await readBody(req, res)).data;
      const address = data ? URL.parse(data.code) : null;
      const result = consume(attempts, key, attempt, address);
      if (!address || result === 400) return res.status(400).json({ error: 'The address does not match this sign-in.' });
      if (result === 410) return res.sendStatus(410);
      const url = new URL(req.originalUrl, 'http://localhost');
      const status = await callOpenCode(req, 'GET', url.pathname.replace(/\/callback$/, '') + url.search);
      if (!status.ok || !pendingResult.safeParse(await status.json()).success) return res.sendStatus(410);
      const response = await fetch(address, { redirect: 'manual', signal: AbortSignal.timeout(5_000) });
      await response.body?.cancel();
      return res.status(response.ok ? 204 : 502).end();
    } catch { return res.status(502).json({ error: 'The callback could not reach this sign-in.' }); }
  });
};

import crypto from 'node:crypto';
import { z } from 'zod';
import { binding } from '../../native.js';
import type { Request, RequestHandler, Response } from '../shared/http-contracts.js';
import type * as API from '../../../contracts/lib/machine-work/account-consent.js';
export type { AccountConsentDependencies, ConsentClient, ConsentState } from '../../../contracts/lib/machine-work/account-consent.js';

type Entry = { id: string; hub: string; email: string | null; expiresAt: number; state: 'pending' | 'allowed' | 'declined' };
const stateAt = binding<(entry: Entry, now: number) => Exclude<API.ConsentState, 'not-needed'>>('machineWork.consentState');
const isAccountRoute = binding<(url: string) => boolean>('machineWork.accountRoute');
export const ACCOUNT_CONSENT_ROUTE = '/api/openchamber/node/account-consent';
export const ACCOUNT_CONSENT_EVENT = 'openchamber:account-consent.changed';
export const ACCOUNT_CONSENT_MS = 600000;
const methods = new Set(['pairing', 'password', 'passkey', 'desktop', 'account-grant']);
const question = z.object({ email: z.string().trim().min(1).max(320).nullable().optional() });
const decision = z.object({ allow: z.boolean() });
const refuse = (res: Response, status: number, code: string, error: string) => { res.status(status).json({ error, code }); };

export const hubConsented: typeof API.hubConsented = ({ authMethod }) => authMethod !== null && methods.has(authMethod);
export const createAccountConsent: typeof API.createAccountConsent = ({ clientOfToken, broadcast, now = Date.now }) => {
  const entries = new Map<string, Entry>();
  const changed = () => broadcast({ type: ACCOUNT_CONSENT_EVENT, properties: {} });
  async function hubOf(req: Request) {
    const token = /^Bearer\s+(oc_client_\S+)$/i.exec(req.headers.authorization?.trim() ?? '')?.[1];
    const client = token ? await clientOfToken(token, req) : null;
    return client?.clientKind === 'hub' ? client : null;
  }
  function view(client: API.ConsentClient) {
    if (hubConsented(client)) return { state: 'not-needed' as const, expiresAt: null };
    const entry = entries.get(client.id);
    return entry ? { state: stateAt(entry, now()), expiresAt: entry.expiresAt } : null;
  }
  function allows(client: API.ConsentClient) {
    const state = view(client)?.state;
    return state === 'not-needed' || state === 'allowed';
  }
  function ask(client: API.ConsentClient, email: string | null) {
    const state = view(client)?.state;
    if (state === undefined || state === 'declined' || state === 'expired') {
      entries.set(client.id, { id: crypto.randomUUID(), hub: client.label, email, expiresAt: now() + ACCOUNT_CONSENT_MS, state: 'pending' });
      changed();
    }
    return view(client);
  }
  const waiting = () => [...entries.values()].filter(entry => stateAt(entry, now()) === 'pending');
  const route = (handler: (req: Request, res: Response, hub: API.ConsentClient | null) => void): RequestHandler => async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    try { handler(req, res, await hubOf(req)); } catch (error) { next(error); }
  };
  const asHub = (handler: (hub: API.ConsentClient, req: Request, res: Response) => void) => route((req, res, hub) => {
    if (hub) handler(hub, req, res);
    else refuse(res, 403, 'hub_only', 'Only a hub asks for this');
  });
  const asPerson = (handler: (req: Request, res: Response) => void) => route((req, res, hub) => {
    if (hub) refuse(res, 403, 'hub_not_allowed', 'Only a person on this computer can answer');
    else handler(req, res);
  });
  return {
    guard(req, res, next) {
      if (!isAccountRoute(req.originalUrl || req.url || '/')) return next();
      void hubOf(req).then(hub => {
        if (!hub || allows(hub)) next();
        else refuse(res, 403, 'consent_required', 'Nobody on this computer has allowed setting it up with an account');
      }, next);
    },
    async hubConsents(req) {
      const hub = await hubOf(req);
      return hub !== null && allows(hub);
    },
    registerRoutes(app, express) {
      const json = express.json({ limit: '8kb' });
      const own = `${ACCOUNT_CONSENT_ROUTE}/request`;
      app.post(own, json, asHub((hub, req, res) => {
        const input = question.safeParse(req.body ?? {}).data;
        if (!input) return refuse(res, 400, 'invalid_request', 'Name the account by its email');
        res.json({ consent: ask(hub, input.email ?? null) });
      }));
      app.get(own, asHub((hub, _req, res) => { res.json({ consent: view(hub) }); }));
      app.delete(own, asHub((hub, _req, res) => {
        if (entries.get(hub.id)?.state === 'pending') {
          entries.delete(hub.id);
          changed();
        }
        res.json({ consent: view(hub) });
      }));
      app.get(ACCOUNT_CONSENT_ROUTE, asPerson((_req, res) => {
        res.json({ requests: waiting().map(({ id, hub, email, expiresAt }) => ({ id, hub, email, expiresAt })) });
      }));
      app.post(`${ACCOUNT_CONSENT_ROUTE}/:id`, json, asPerson((req, res) => {
        const answer = decision.safeParse(req.body).data;
        if (!answer) return refuse(res, 400, 'invalid_request', 'Choose Allow or Decline');
        const entry = waiting().find(item => item.id === req.params.id);
        if (!entry) return refuse(res, 404, 'consent_not_found', 'This request ended or was answered already');
        entry.state = answer.allow ? 'allowed' : 'declined';
        changed();
        res.json({ ok: true });
      }));
    },
  };
};

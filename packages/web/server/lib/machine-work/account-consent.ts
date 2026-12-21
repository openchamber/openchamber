import crypto from 'node:crypto';

import { z } from 'zod';

import type { Application, ExpressFactory, Request, RequestHandler, Response } from '../shared/http-contracts.js';

export const ACCOUNT_CONSENT_ROUTE = '/api/openchamber/node/account-consent';
export const ACCOUNT_CONSENT_EVENT = 'openchamber:account-consent.changed';
export const ACCOUNT_CONSENT_MS = 10 * 60_000;

const ACCOUNT_ROUTE = '/api/openchamber-account';
const HUB_CLIENT_KIND = 'hub';
const CLIENT_BEARER = /^Bearer\s+(oc_client_\S+)$/i;
const authorizationSchema = z.string().transform((header) => CLIENT_BEARER.exec(header.trim())?.[1] ?? null).catch(null);
const CONSENTING_METHODS = new Set(['pairing', 'password', 'passkey', 'desktop', 'account-grant']);

export type ConsentState = 'not-needed' | 'pending' | 'allowed' | 'declined' | 'expired';

export interface ConsentClient {
  id: string;
  label: string;
  clientKind: string | null;
  authMethod: string | null;
}

interface ConsentEntry {
  id: string;
  clientId: string;
  hub: string;
  email: string | null;
  expiresAt: number;
  state: 'pending' | 'allowed' | 'declined';
}

export interface AccountConsentDependencies {
  clientOfToken: (token: string, req: Request) => Promise<ConsentClient | null>;
  broadcast: (event: { type: typeof ACCOUNT_CONSENT_EVENT; properties: Record<string, never> }) => void;
  now?: () => number;
}

const askSchema = z.object({ email: z.string().trim().min(1).max(320).nullable().optional() });
const answerSchema = z.object({ allow: z.boolean() });

const pathnameOf = (req: Request) => {
  const raw = (req.originalUrl || req.url || '/').split(/[?#]/, 1)[0] ?? '/';
  let decoded: string;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    decoded = raw;
  }
  return decoded.replace(/\\/g, '/').replace(/\/{2,}/g, '/').replace(/\/+$/, '').toLowerCase();
};

const isAccountRoute = (pathname: string) => pathname === ACCOUNT_ROUTE || pathname.startsWith(`${ACCOUNT_ROUTE}/`);

const hubClientOf = async (req: Request, clientOfToken: AccountConsentDependencies['clientOfToken']) => {
  const token = authorizationSchema.parse(req.headers.authorization);
  const client = token ? await clientOfToken(token, req) : null;
  return client?.clientKind === HUB_CLIENT_KIND ? client : null;
};

export const hubConsented = (client: Pick<ConsentClient, 'authMethod'>) => client.authMethod !== null && CONSENTING_METHODS.has(client.authMethod);

export function createAccountConsent({ clientOfToken, broadcast, now = Date.now }: AccountConsentDependencies) {
  const entries = new Map<string, ConsentEntry>();

  const stateOf = (entry: ConsentEntry): Exclude<ConsentState, 'not-needed'> => (
    entry.state === 'pending' && now() >= entry.expiresAt ? 'expired' : entry.state
  );
  const changed = () => broadcast({ type: ACCOUNT_CONSENT_EVENT, properties: {} });

  const hubOf = (req: Request) => hubClientOf(req, clientOfToken);
  const allows = (client: ConsentClient) => hubConsented(client) || (() => {
    const entry = entries.get(client.id);
    return entry !== undefined && stateOf(entry) === 'allowed';
  })();

  const view = (client: ConsentClient) => {
    if (hubConsented(client)) return { state: 'not-needed' as const, expiresAt: null };
    const entry = entries.get(client.id);
    return entry ? { state: stateOf(entry), expiresAt: entry.expiresAt } : null;
  };

  const ask = (client: ConsentClient, email: string | null) => {
    const current = view(client);
    if (current && (current.state === 'not-needed' || current.state === 'allowed' || current.state === 'pending')) return current;
    entries.set(client.id, { id: crypto.randomUUID(), clientId: client.id, hub: client.label, email, expiresAt: now() + ACCOUNT_CONSENT_MS, state: 'pending' });
    changed();
    return view(client);
  };

  const withdraw = (client: ConsentClient) => {
    const entry = entries.get(client.id);
    if (entry?.state !== 'pending') return;
    entries.delete(client.id);
    changed();
  };

  const decide = (id: string, allow: boolean) => {
    const entry = [...entries.values()].find((candidate) => candidate.id === id);
    if (!entry || stateOf(entry) !== 'pending') return false;
    entry.state = allow ? 'allowed' : 'declined';
    changed();
    return true;
  };

  const pending = () => [...entries.values()]
    .filter((entry) => stateOf(entry) === 'pending')
    .map((entry) => ({ id: entry.id, hub: entry.hub, email: entry.email, expiresAt: entry.expiresAt }));

  const guard: RequestHandler = (req, res, next) => {
    if (!isAccountRoute(pathnameOf(req))) {
      next();
      return;
    }
    void hubOf(req).then((hub) => {
      if (!hub || allows(hub)) {
        next();
        return;
      }
      res.status(403).json({ error: 'Nobody on this computer has allowed setting it up with an account', code: 'consent_required' });
    }, next);
  };

  const refuseHub = async (req: Request, res: Response) => {
    if (!await hubOf(req)) return false;
    res.status(403).json({ error: 'Only a person on this computer can answer', code: 'hub_not_allowed' });
    return true;
  };

  const registerRoutes = (app: Application, express: ExpressFactory) => {
    const json = express.json({ limit: '8kb' });
    const asHub = (handler: (hub: ConsentClient, req: Request, res: Response) => void): RequestHandler => async (req, res, next) => {
      res.setHeader('Cache-Control', 'no-store');
      try {
        const hub = await hubOf(req);
        if (!hub) {
          res.status(403).json({ error: 'Only a hub asks for this', code: 'hub_only' });
          return;
        }
        handler(hub, req, res);
      } catch (error) {
        next(error);
      }
    };
    app.post(`${ACCOUNT_CONSENT_ROUTE}/request`, json, asHub((hub, req, res) => {
      const parsed = askSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: 'Name the account by its email', code: 'invalid_request' });
        return;
      }
      res.json({ consent: ask(hub, parsed.data.email ?? null) });
    }));
    app.get(`${ACCOUNT_CONSENT_ROUTE}/request`, asHub((hub, _req, res) => { res.json({ consent: view(hub) }); }));
    app.delete(`${ACCOUNT_CONSENT_ROUTE}/request`, asHub((hub, _req, res) => {
      withdraw(hub);
      res.json({ consent: view(hub) });
    }));
    app.get(ACCOUNT_CONSENT_ROUTE, async (req, res, next) => {
      res.setHeader('Cache-Control', 'no-store');
      try {
        if (await refuseHub(req, res)) return;
        res.json({ requests: pending() });
      } catch (error) {
        next(error);
      }
    });
    app.post(`${ACCOUNT_CONSENT_ROUTE}/:id`, json, async (req, res, next) => {
      res.setHeader('Cache-Control', 'no-store');
      try {
        if (await refuseHub(req, res)) return;
        const parsed = answerSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Choose Allow or Decline', code: 'invalid_request' });
          return;
        }
        if (!decide(req.params.id ?? '', parsed.data.allow)) {
          res.status(404).json({ error: 'This request ended or was answered already', code: 'consent_not_found' });
          return;
        }
        res.json({ ok: true });
      } catch (error) {
        next(error);
      }
    });
  };

  const hubConsents = async (req: Request) => {
    const hub = await hubOf(req);
    return hub !== null && allows(hub);
  };

  return { guard, registerRoutes, hubConsents };
}

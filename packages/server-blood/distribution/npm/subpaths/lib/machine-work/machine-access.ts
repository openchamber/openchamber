import syncFs from 'node:fs';
import fs from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { HUB_CLIENT_KIND } from '../client-auth/hub-clients.js';
import { isAccountMachineIdentity } from '../client-auth/remote-clients.js';
import { getBearerTokenFromRequest } from '../ui-auth/bearer-token.js';
import type { Request, RequestHandler, Response } from '../shared/http-contracts.js';
import type * as API from '../../../contracts/lib/machine-work/machine-access.js';
export type { MachineAccess, MachineAccessDependencies } from '../../../contracts/lib/machine-work/machine-access.js';

export const MACHINE_ACCESS_ROUTE = '/api/openchamber/node/machine-access';
const access = z.object({ allowAccountHubs: z.boolean() });
export const createMachineAccess: typeof API.createMachineAccess = ({ dataDir, isServer }) => {
  const path = join(dataDir, 'machine-work', 'machine-access.json');
  const listeners = new Set<() => Promise<void>>();
  let tail = Promise.resolve();
  let saved: { choice: boolean | null } | undefined;
  function read() {
    try { return access.safeParse(JSON.parse(syncFs.readFileSync(path, 'utf8'))).data?.allowAccountHubs ?? null; } catch { return null; }
  }
  function allowsAccountHubs() {
    saved ??= { choice: read() };
    return saved.choice ?? isServer;
  }
  async function save(allow: boolean) {
    const before = allowsAccountHubs();
    await fs.mkdir(dirname(path), { recursive: true, mode: 0o700 });
    const temporary = `${path}.${process.pid}.tmp`;
    await fs.writeFile(temporary, JSON.stringify({ allowAccountHubs: allow }), { mode: 0o600 });
    await fs.rename(temporary, path);
    saved = { choice: allow };
    if (before && !allow) await Promise.all([...listeners].map(listener => listener()));
  }
  function change(allow: boolean) {
    const result = tail.then(() => save(allow));
    tail = result.catch(() => undefined);
    return result;
  }
  return {
    allowsAccountHubs,
    onClosed(listener) { listeners.add(listener); },
    registerRoutes(app, express, clientOfToken) {
      const asPerson = (handler: (req: Request, res: Response) => Promise<void> | void): RequestHandler => async (req, res, next) => {
        res.setHeader('Cache-Control', 'no-store');
        try {
          const token = getBearerTokenFromRequest(req);
          const client = token ? await clientOfToken(token, req) : null;
          if (token && (!client || client.clientKind === HUB_CLIENT_KIND || isAccountMachineIdentity(client))) {
            res.status(403).json({ error: 'Only a person on this computer can change this', code: 'hub_not_allowed' });
          } else await handler(req, res);
        } catch (error) { next(error); }
      };
      const show = (res: Response) => { res.json({ allowAccountHubs: allowsAccountHubs() }); };
      app.get(MACHINE_ACCESS_ROUTE, asPerson((_req, res) => show(res)));
      app.put(MACHINE_ACCESS_ROUTE, express.json({ limit: '1kb' }), asPerson(async (req, res) => {
        const input = access.safeParse(req.body).data;
        if (!input) {
          res.status(400).json({ error: 'Say whether your other machines may use this computer', code: 'invalid_request' });
          return;
        }
        await change(input.allowAccountHubs);
        show(res);
      }));
    },
  };
};

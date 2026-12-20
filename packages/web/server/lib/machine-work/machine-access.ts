import fs from 'node:fs';
import path from 'node:path';

import { z } from 'zod';

import type { RemoteClient } from '../client-auth/contracts.js';
import { HUB_CLIENT_KIND } from '../client-auth/hub-clients.js';
import { isAccountMachineIdentity } from '../client-auth/remote-clients.js';
import type { Application, ExpressFactory, Request, Response } from '../shared/http-contracts.js';
import { getBearerTokenFromRequest } from '../ui-auth/ui-auth.js';

export const MACHINE_ACCESS_ROUTE = '/api/openchamber/node/machine-access';
const ACCESS_FILE = path.join('machine-work', 'machine-access.json');

const accessSchema = z.object({ allowAccountHubs: z.boolean() });

export interface MachineAccessDependencies {
  dataDir: string;
  isServer: boolean;
}

export function createMachineAccess({ dataDir, isServer }: MachineAccessDependencies) {
  const filePath = path.join(dataDir, ACCESS_FILE);
  let stored: boolean | null | undefined;
  let accessChange = Promise.resolve();
  const closedListeners = new Set<() => Promise<void>>();

  const readStored = () => {
    if (stored !== undefined) return stored;
    try {
      const parsed = accessSchema.safeParse(JSON.parse(fs.readFileSync(filePath, 'utf8')));
      stored = parsed.success ? parsed.data.allowAccountHubs : null;
    } catch {
      stored = null;
    }
    return stored;
  };

  const allowsAccountHubs = () => readStored() ?? isServer;

  const persistAccess = async (allow: boolean) => {
    const before = allowsAccountHubs();
    await fs.promises.mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });
    const temporary = `${filePath}.${process.pid}.tmp`;
    await fs.promises.writeFile(temporary, JSON.stringify({ allowAccountHubs: allow }), { mode: 0o600 });
    await fs.promises.rename(temporary, filePath);
    stored = allow;
    if (before && !allow) await Promise.all([...closedListeners].map((listener) => listener()));
  };

  const setAllowsAccountHubs = (allow: boolean) => {
    const changed = accessChange.then(() => persistAccess(allow));
    accessChange = changed.catch(() => undefined);
    return changed;
  };

  const onClosed = (listener: () => Promise<void>) => {
    closedListeners.add(listener);
  };

  const registerRoutes = (app: Application, express: ExpressFactory, clientOfToken: (token: string, req: Request) => Promise<RemoteClient | null>) => {
    const refuseMachine = async (req: Request, res: Response) => {
      const token = getBearerTokenFromRequest(req);
      if (!token) return false;
      const client = await clientOfToken(token, req);
      if (client && client.clientKind !== HUB_CLIENT_KIND && !isAccountMachineIdentity(client)) return false;
      res.status(403).json({ error: 'Only a person on this computer can change this', code: 'hub_not_allowed' });
      return true;
    };
    app.get(MACHINE_ACCESS_ROUTE, async (req, res, next) => {
      res.setHeader('Cache-Control', 'no-store');
      try {
        if (await refuseMachine(req, res)) return;
        res.json({ allowAccountHubs: allowsAccountHubs() });
      } catch (error) {
        next(error);
      }
    });
    app.put(MACHINE_ACCESS_ROUTE, express.json({ limit: '1kb' }), async (req, res, next) => {
      res.setHeader('Cache-Control', 'no-store');
      try {
        if (await refuseMachine(req, res)) return;
        const parsed = accessSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Say whether your other machines may use this computer', code: 'invalid_request' });
          return;
        }
        await setAllowsAccountHubs(parsed.data.allowAccountHubs);
        res.json({ allowAccountHubs: allowsAccountHubs() });
      } catch (error) {
        next(error);
      }
    });
  };

  return { allowsAccountHubs, onClosed, registerRoutes };
}

export type MachineAccess = ReturnType<typeof createMachineAccess>;

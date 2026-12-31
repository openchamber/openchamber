import { z } from 'zod';
import { areRemoteMachinesBlocked, REMOTE_MACHINES_BLOCKED_ERROR } from '../enterprise-mode.js';
import { NODES_ROUTE } from '../nodes/http.js';
import { identifyHubCaller } from '../nodes/wiring.js';
import { accountsEnabled } from '../openchamber-account/endpoint.js';
import { answerAccountsOff } from '../openchamber-account/off-switch.js';
import { ACCOUNT_CONSENT_ROUTE, createAccountConsent } from './account-consent.js';
import { createAccountMachines } from './account-machines.js';
import { createPairedEnrolments, ENROLMENT_CLAIM_ROUTE, registerEnrolmentClaimRoute } from './enrolment-claim.js';
import { registerMachineIntakeRoutes } from './intake.js';
import { MACHINE_ACCESS_ROUTE } from './machine-access.js';
import { registerHubSecretRoutes, registerMachineSecretRoutes } from './secret-answer.js';
import { createMachineWork } from './server.js';
import type { Request, RequestHandler } from '../shared/http-contracts.js';
import type { AccountMachineView } from '../../../contracts/lib/machine-work/account-machines.js';
import type * as API from '../../../contracts/lib/machine-work/extension.js';
export type { MachineWorkExtensionDependencies } from '../../../contracts/lib/machine-work/extension.js';
export { createOpenCodeMoveAccess } from './opencode-move.js';
export { assertSessionMoveWriteAllowed, guardMoveWriteUrl } from './move-participant.js';

const server = z.string().regex(/^[\w-]{20,64}$/);
export const machineWorkExtension: typeof API.machineWorkExtension = ({
  accountKeys, validateDirectory, sessions, registerProject, accountRuntime, clientOfToken, broadcast, machineAccess, personDevice, secrets,
}) => hub => {
  const { requestNode, prepareMachineFileSeal, isKnownNode, knownNodes, liveOfNode, demandNodeStatus, rereadNodeProjects, dataDir,
    getRelayIdentity, openMachineFilePayload } = hub;
  const work = createMachineWork({
    requestNode, prepareMachineFileSeal, isKnownNode, knownNodes, liveOfNode, demandNodeStatus, rereadNodeProjects, dataDir, validateDirectory, accountKeys,
    sessions: {
      ...sessions, readProjects: hub.readProjectPaths, getRelayIdentity, openMachineFilePayload,
      machine: async () => ({ serverId: await hub.getServerId(), label: hub.readServerLabel() }),
    },
    accountEmail() {
      const status = accountRuntime().status();
      return status.available ? status.accounts[0]?.email ?? null : null;
    },
  });
  const shared = { keys: accountKeys, isBlocked: areRemoteMachinesBlocked };
  const accounts = accountsEnabled() ? {
    machines: createAccountMachines({ ...shared, hub, account: accountRuntime, autoConnect: personDevice }),
    enrolments: createPairedEnrolments({ ...shared, knownNodes, requestNode, ownServerId: hub.getServerId }),
    consent: createAccountConsent({ clientOfToken, broadcast }),
  } : null;
  accounts?.machines.start();
  accounts?.enrolments.start();
  const guard: RequestHandler = accounts
    ? (req, res, next) => accounts.consent.guard(req, res, () => work.guardMovedSessions(req, res, next)) : work.guardMovedSessions;
  return {
    guard,
    hiddenSources: accounts ? [] : ['account'],
    renewAccountNode: accounts?.machines.renew,
    async beforeRelayDial({ serverId }) { await accounts?.machines.wake(serverId); },
    close() {
      work.close();
      accounts?.machines.stop();
      accounts?.enrolments.stop();
    },
    registerRoutes(app, express) {
      const route = `${NODES_ROUTE}/account-machines`;
      registerHubSecretRoutes(app, express, {
        requestNode, prepareMachineFileSeal, knownNodes, liveOf: liveOfNode, demandStatus: demandNodeStatus, hubOf: identifyHubCaller,
      });
      registerMachineSecretRoutes(app, express, { secrets, hubOf: identifyHubCaller, openSealed: openMachineFilePayload });
      if (accounts) {
        const { machines, consent } = accounts;
        const listed = (read: (req: Request) => Promise<AccountMachineView[]> | null): RequestHandler => async (req, res) => {
          res.setHeader('Cache-Control', 'no-store');
          if (areRemoteMachinesBlocked()) return res.status(403).json({ error: REMOTE_MACHINES_BLOCKED_ERROR, code: 'enterprise_mode' });
          try {
            const rows = read(req);
            if (!rows) return res.status(400).json({ error: 'Name a machine', code: 'invalid_request' });
            return res.json({ machines: await rows });
          } catch (error) {
            return res.status(502).json({ error: error instanceof Error ? error.message : String(error), code: 'account_unreachable' });
          }
        };
        app.get(route, listed(() => machines.list()));
        app.post(`${route}/:serverId/connect`, listed(req => {
          const id = server.safeParse(req.params.serverId).data;
          return id ? machines.connectNow(id) : null;
        }));
        consent.registerRoutes(app, express);
        registerEnrolmentClaimRoute(app, {
          express, keys: accountKeys, identity: getRelayIdentity, hubOf: identifyHubCaller, hubConsents: consent.hubConsents,
        });
        machineAccess.registerRoutes(app, express, clientOfToken);
      } else for (const path of [route, ACCOUNT_CONSENT_ROUTE, MACHINE_ACCESS_ROUTE, ENROLMENT_CLAIM_ROUTE]) answerAccountsOff(app, path);
      work.registerRoutes(app, express);
      registerMachineIntakeRoutes(app, { express, registerProject });
    },
  };
};

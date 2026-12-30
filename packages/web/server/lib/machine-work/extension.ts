import { accountsEnabled } from '../openchamber-account/endpoint.js';
import { answerAccountsOff } from '../openchamber-account/off-switch.js';
import { z } from 'zod';

import type { MachinesExtension, MachinesHubAccess } from '../nodes/wiring.js';
import { areRemoteMachinesBlocked, REMOTE_MACHINES_BLOCKED_ERROR } from '../enterprise-mode.js';
import { NODES_ROUTE } from '../nodes/http.js';
import { identifyHubCaller } from '../nodes/wiring.js';
import type { OpenChamberAccountRuntime } from '../openchamber-account/runtime.js';
import { createAccountConsent, ACCOUNT_CONSENT_ROUTE, type AccountConsentDependencies } from './account-consent.js';
import { createAccountMachines } from './account-machines.js';
import { createPairedEnrolments, ENROLMENT_CLAIM_ROUTE, registerEnrolmentClaimRoute } from './enrolment-claim.js';
import { MACHINE_ACCESS_ROUTE, type MachineAccess } from './machine-access.js';
import { registerMachineIntakeRoutes } from './intake.js';
import type { MoveSessionAccess } from './move-participant.js';
import { registerHubSecretRoutes, registerMachineSecretRoutes } from './secret-answer.js';
import { createMachineWork, type MachineWorkDependencies } from './server.js';

export { createOpenCodeMoveAccess } from './opencode-move.js';
export { assertSessionMoveWriteAllowed, guardMoveWriteUrl } from './move-participant.js';

export interface MachineWorkExtensionDependencies {
  accountKeys: MachineWorkDependencies['accountKeys'];
  validateDirectory: MachineWorkDependencies['validateDirectory'];
  sessions: Pick<MoveSessionAccess, 'openCode' | 'assertIdle' | 'prepareImportDurability'>;
  registerProject: Parameters<typeof registerMachineIntakeRoutes>[1]['registerProject'];
  accountRuntime: () => Pick<OpenChamberAccountRuntime, 'lease' | 'machines' | 'connectGrant' | 'wake' | 'status'>;
  clientOfToken: Parameters<MachineAccess['registerRoutes']>[2];
  broadcast: AccountConsentDependencies['broadcast'];
  machineAccess: Pick<MachineAccess, 'registerRoutes'>;
  personDevice: boolean;
  secrets: Parameters<typeof registerMachineSecretRoutes>[2]['secrets'];
}

const accountEmailOf = (account: Pick<OpenChamberAccountRuntime, 'status'>) => {
  const status = account.status();
  return status.available ? status.accounts[0]?.email ?? null : null;
};

export const machineWorkExtension = ({ accountKeys, validateDirectory, sessions, registerProject, accountRuntime, clientOfToken, broadcast, machineAccess, personDevice, secrets }: MachineWorkExtensionDependencies) => (hub: MachinesHubAccess): MachinesExtension => {
  const work = createMachineWork({
    requestNode: hub.requestNode,
    prepareMachineFileSeal: hub.prepareMachineFileSeal,
    isKnownNode: hub.isKnownNode,
    knownNodes: hub.knownNodes,
    liveOfNode: hub.liveOfNode,
    demandNodeStatus: hub.demandNodeStatus,
    rereadNodeProjects: hub.rereadNodeProjects,
    validateDirectory,
    dataDir: hub.dataDir,
    sessions: {
      ...sessions,
      readProjects: hub.readProjectPaths,
      getRelayIdentity: hub.getRelayIdentity,
      openMachineFilePayload: hub.openMachineFilePayload,
      machine: async () => ({ serverId: await hub.getServerId(), label: hub.readServerLabel() }),
    },
    accountKeys,
    accountEmail: () => accountEmailOf(accountRuntime()),
  });
  const accountMachines = accountsEnabled() ? createAccountMachines({ hub, account: accountRuntime, keys: accountKeys, isBlocked: areRemoteMachinesBlocked, autoConnect: personDevice }) : null;
  accountMachines?.start();
  const pairedEnrolments = accountMachines ? createPairedEnrolments({
    keys: accountKeys, knownNodes: hub.knownNodes, requestNode: hub.requestNode, ownServerId: hub.getServerId, isBlocked: areRemoteMachinesBlocked,
  }) : null;
  pairedEnrolments?.start();
  const consent = accountMachines ? createAccountConsent({ clientOfToken, broadcast }) : null;
  return {
    close: () => { work.close(); accountMachines?.stop(); pairedEnrolments?.stop(); },
    guard: consent ? (req, res, next) => consent.guard(req, res, () => work.guardMovedSessions(req, res, next)) : work.guardMovedSessions,
    beforeRelayDial: async (route) => { await accountMachines?.wake(route.serverId); },
    renewAccountNode: accountMachines?.renew,
    hiddenSources: accountMachines ? [] : ['account'],
    registerRoutes: (app, express) => {
      registerHubSecretRoutes(app, express, {
        requestNode: hub.requestNode,
        prepareMachineFileSeal: hub.prepareMachineFileSeal,
        hubOf: identifyHubCaller,
        knownNodes: hub.knownNodes,
        liveOf: hub.liveOfNode,
        demandStatus: hub.demandNodeStatus,
      });
      registerMachineSecretRoutes(app, express, { secrets, hubOf: identifyHubCaller, openSealed: hub.openMachineFilePayload });
      if (!accountMachines || !consent) {
        answerAccountsOff(app, `${NODES_ROUTE}/account-machines`);
        answerAccountsOff(app, ACCOUNT_CONSENT_ROUTE);
        answerAccountsOff(app, MACHINE_ACCESS_ROUTE);
        answerAccountsOff(app, ENROLMENT_CLAIM_ROUTE);
        work.registerRoutes(app, express);
        registerMachineIntakeRoutes(app, { express, registerProject });
        return;
      }
      app.get(`${NODES_ROUTE}/account-machines`, async (_req, res) => {
        res.setHeader('Cache-Control', 'no-store');
        if (areRemoteMachinesBlocked()) return res.status(403).json({ error: REMOTE_MACHINES_BLOCKED_ERROR, code: 'enterprise_mode' });
        try {
          return res.json({ machines: await accountMachines.list() });
        } catch (error) {
          return res.status(502).json({ error: error instanceof Error ? error.message : String(error), code: 'account_unreachable' });
        }
      });
      app.post(`${NODES_ROUTE}/account-machines/:serverId/connect`, async (req, res) => {
        res.setHeader('Cache-Control', 'no-store');
        if (areRemoteMachinesBlocked()) return res.status(403).json({ error: REMOTE_MACHINES_BLOCKED_ERROR, code: 'enterprise_mode' });
        const serverId = z.string().regex(/^[A-Za-z0-9_-]{20,64}$/).safeParse(req.params.serverId).data ?? null;
        if (!serverId) return res.status(400).json({ error: 'Name a machine', code: 'invalid_request' });
        try {
          return res.json({ machines: await accountMachines.connectNow(serverId) });
        } catch (error) {
          return res.status(502).json({ error: error instanceof Error ? error.message : String(error), code: 'account_unreachable' });
        }
      });
      consent.registerRoutes(app, express);
      registerEnrolmentClaimRoute(app, { express, keys: accountKeys, identity: hub.getRelayIdentity, hubOf: identifyHubCaller, hubConsents: consent.hubConsents });
      machineAccess.registerRoutes(app, express, clientOfToken);
      work.registerRoutes(app, express);
      registerMachineIntakeRoutes(app, { express, registerProject });
    },
  };
};

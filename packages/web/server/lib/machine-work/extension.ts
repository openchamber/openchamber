import { accountsEnabled } from '../openchamber-account/endpoint.js';
import { answerAccountsOff } from '../openchamber-account/off-switch.js';
import { z } from 'zod';

import type { MachinesExtension, MachinesHubAccess } from '../nodes/wiring.js';
import { areRemoteMachinesBlocked, REMOTE_MACHINES_BLOCKED_ERROR } from '../enterprise-mode.js';
import { NODES_ROUTE } from '../nodes/http.js';
import type { OpenChamberAccountRuntime } from '../openchamber-account/runtime.js';
import { createAccountMachines } from './account-machines.js';
import { registerMachineIntakeRoutes } from './intake.js';
import type { MoveSessionDependencies } from './move-session.js';
import { createMachineWork, type MachineWorkDependencies } from './server.js';

export interface MachineWorkExtensionDependencies {
  accountKeys: MachineWorkDependencies['accountKeys'];
  validateDirectory: MachineWorkDependencies['validateDirectory'];
  exportSession: MoveSessionDependencies['exportSession'];
  writeMetadata: MoveSessionDependencies['writeMetadata'];
  registerProject: Parameters<typeof registerMachineIntakeRoutes>[1]['registerProject'];
  accountRuntime: () => Pick<OpenChamberAccountRuntime, 'lease' | 'machines' | 'connectGrant' | 'wake'>;
}

export const machineWorkExtension = ({ accountKeys, validateDirectory, exportSession, writeMetadata, registerProject, accountRuntime }: MachineWorkExtensionDependencies) => (hub: MachinesHubAccess): MachinesExtension => {
  const work = createMachineWork({
    requestNode: hub.requestNode,
    isKnownNode: hub.isKnownNode,
    knownNodes: hub.knownNodes,
    liveOfNode: hub.liveOfNode,
    validateDirectory,
    dataDir: hub.dataDir,
    sessions: {
      exportSession,
      sessionBusy: (sessionId) => {
        const sessionStatus = hub.readSessionStates()[sessionId]?.status;
        return sessionStatus === 'busy' || sessionStatus === 'retry';
      },
      writeMetadata,
      hub: async () => ({ serverId: await hub.getServerId(), label: hub.readServerLabel() }),
    },
    accountKeys,
  });
  const accountMachines = accountsEnabled() ? createAccountMachines({ hub, account: accountRuntime, keys: accountKeys, isBlocked: areRemoteMachinesBlocked }) : null;
  accountMachines?.start();
  return {
    guard: work.guardMovedSessions,
    beforeRelayDial: async (route) => { await accountMachines?.wake(route.serverId); },
    hiddenSources: accountMachines ? [] : ['account'],
    registerRoutes: (app, express) => {
      if (!accountMachines) {
        answerAccountsOff(app, `${NODES_ROUTE}/account-machines`);
        work.registerRoutes(app, express);
        registerMachineIntakeRoutes(app, { express, registerProject, readProjects: hub.readProjectPaths });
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
      work.registerRoutes(app, express);
      registerMachineIntakeRoutes(app, { express, registerProject, readProjects: hub.readProjectPaths });
    },
  };
};

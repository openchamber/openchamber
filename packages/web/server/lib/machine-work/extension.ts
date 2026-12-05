import type { MachinesExtension, MachinesHubAccess } from '../nodes/wiring.js';
import { registerMachineIntakeRoutes } from './intake.js';
import type { MoveSessionDependencies } from './move-session.js';
import { createMachineWork, type MachineWorkDependencies } from './server.js';

export interface MachineWorkExtensionDependencies {
  accountKeys: MachineWorkDependencies['accountKeys'];
  validateDirectory: MachineWorkDependencies['validateDirectory'];
  exportSession: MoveSessionDependencies['exportSession'];
  writeMetadata: MoveSessionDependencies['writeMetadata'];
  registerProject: Parameters<typeof registerMachineIntakeRoutes>[1]['registerProject'];
}

export const machineWorkExtension = ({ accountKeys, validateDirectory, exportSession, writeMetadata, registerProject }: MachineWorkExtensionDependencies) => (hub: MachinesHubAccess): MachinesExtension => {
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
  return {
    guard: work.guardMovedSessions,
    registerRoutes: (app, express) => {
      work.registerRoutes(app, express);
      registerMachineIntakeRoutes(app, { express, registerProject, readProjects: hub.readProjectPaths });
    },
  };
};

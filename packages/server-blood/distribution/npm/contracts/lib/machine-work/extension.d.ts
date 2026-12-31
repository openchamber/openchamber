import type { MachinesExtension, MachinesHubAccess } from '../nodes/wiring.js';
import type { OpenChamberAccountRuntime } from '../openchamber-account/runtime.js';
import { type AccountConsentDependencies } from './account-consent.js';
import { type MachineAccess } from './machine-access.js';
import { registerMachineIntakeRoutes } from './intake.js';
import type { MoveSessionAccess } from './move-participant.js';
import { registerMachineSecretRoutes } from './secret-answer.js';
import { type MachineWorkDependencies } from './server.js';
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
export declare const machineWorkExtension: ({ accountKeys, validateDirectory, sessions, registerProject, accountRuntime, clientOfToken, broadcast, machineAccess, personDevice, secrets }: MachineWorkExtensionDependencies) => (hub: MachinesHubAccess) => MachinesExtension;

import { readAnswerText } from '../../machine-answer.js';
import { areRemoteMachineFilesBlocked, REMOTE_MACHINE_FILES_BLOCKED_ERROR } from '../enterprise-mode.js';
import { createMachineFileSeal, MACHINE_FILE_KEY_ROUTE, verifyMachineFileKey } from '../node-self/file-seal.js';
import { failureCode } from './errors.js';
import { machineKeyChanged, MachineFileSealError, sameMachineFileKey } from './machine-file-key.js';
import type * as API from '../../../contracts/lib/nodes/file-sealing.js';
export { machineKeyChanged, MachineFileSealError, sameMachineFileKey };
export type { PrepareMachineFileSeal } from '../../../contracts/lib/nodes/file-sealing.js';

export const machineFilesNeedUpdate: typeof API.machineFilesNeedUpdate = name =>
  new MachineFileSealError('insecure_route', `Update OpenChamber on ${name} to send files to it over this connection`);
export const verifyFileKeyAnswer: typeof API.verifyFileKeyAnswer = async (text, machine) => {
  const key = await verifyMachineFileKey(text, machine.serverId);
  if (!key) throw machineKeyChanged(machine.name);
  return key;
};
const missing = () => new MachineFileSealError('node_not_found', 'There is no such machine', 404);
export const createMachineFileSealing: typeof API.createMachineFileSealing = ({ registry, request }) =>
  async (id, kind = 'project-files') => {
    function check() {
      if (kind === 'project-files' && areRemoteMachineFilesBlocked()) {
        throw new MachineFileSealError('enterprise_mode', REMOTE_MACHINE_FILES_BLOCKED_ERROR, 403);
      }
    }
    check();
    const machine = (await registry.list()).find(item => item.id === id);
    if (!machine) throw missing();
    const response = await request(id, { method: 'GET', path: MACHINE_FILE_KEY_ROUTE, headers: { accept: 'application/json' },
      timeoutMs: 15000 }).catch(error => {
      if (failureCode(error) === 'server_mismatch') throw machineKeyChanged(machine.name);
      throw error;
    });
    if (response.status !== 200) {
      response.body.destroy();
      if (response.status === 404 || response.status === 405) throw machineFilesNeedUpdate(machine.name);
      throw new MachineFileSealError('file_key_unavailable', `Could not verify the file encryption key on ${machine.name}`,
        response.status >= 500 ? 503 : 409);
    }
    const fileKey = await verifyFileKeyAnswer(await readAnswerText(response.body, 4096), machine);
    const saved = await registry.update(id, latest => {
      if (latest.serverId !== machine.serverId || (latest.fileKey && !sameMachineFileKey(latest.fileKey, fileKey))) {
        throw machineKeyChanged(latest.name);
      }
      if (latest.removal === 'pending' || latest.clientId !== machine.clientId) {
        throw new MachineFileSealError('node_refused', `The connection to ${latest.name} changed. Try sending the files again.`);
      }
      return latest.fileKey ? latest : { ...latest, fileKey };
    });
    if (!saved) throw missing();
    const seal = await createMachineFileSeal(saved.serverId, fileKey);
    return (payload, purpose) => { check(); return seal(payload, purpose); };
  };

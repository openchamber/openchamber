import { binding } from '../../native.js';
import { AGENTS_OFF, SCHEDULER_ACTIONS } from '../nodes/agent-actions.js';
import { OpenChamberControlError } from './error.js';
import type { createAgentToolGate as Create } from '../../../contracts/lib/openchamber-control/agent-tool-gate.js';
import type { HubStanding } from '../../../contracts/lib/client-auth/hub-clients.js';

type Settings = Awaited<ReturnType<Parameters<typeof Create>[0]['readSettingsFromDiskMigrated']>>;
const check = binding<{
  (mode: 'settings', settings: Settings, error: typeof OpenChamberControlError, scheduled: Set<string>, action: string): void;
  (mode: 'standing', standing: HubStanding, error: typeof OpenChamberControlError, policy: typeof AGENTS_OFF): void;
}>('core.agentGate');
export const createAgentToolGate: typeof Create = ({ readSettingsFromDiskMigrated }) => {
  async function assertOn(action: string) {
    check('settings', await readSettingsFromDiskMigrated(), OpenChamberControlError, SCHEDULER_ACTIONS, action);
  }
  return {
    assertOn,
    hubSave(action, { hubCaller, hubStanding }) {
      if (!hubCaller) return {};
      return {
        fromHub: true,
        async recheck() {
          await assertOn(action);
          check('standing', hubStanding ? await hubStanding() : 'revoked', OpenChamberControlError, AGENTS_OFF);
        },
      };
    },
  };
};

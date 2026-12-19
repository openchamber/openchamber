import { OpenChamberControlError } from './error.js';
import { AGENTS_OFF, SCHEDULER_ACTIONS } from '../nodes/agent-actions.js';
import type { HubCaller } from '../node-self/routes.js';
import type { HubStanding } from '../client-auth/hub-clients.js';

interface AgentToolGateDependencies {
  readSettingsFromDiskMigrated: () => Promise<{ agentScheduleToolEnabled?: unknown; agentControlToolEnabled?: unknown } | null>;
}

export const createAgentToolGate = ({ readSettingsFromDiskMigrated }: AgentToolGateDependencies) => {
  const assertOn = async (action: string) => {
    const settings = await readSettingsFromDiskMigrated();
    const key = SCHEDULER_ACTIONS.has(action) ? 'agentScheduleToolEnabled' : 'agentControlToolEnabled';
    if (!settings || settings[key] === false) throw new OpenChamberControlError('The agent tool is turned off on this machine', 403);
  };

  const hubSave = (action: string, { hubCaller, hubStanding }: { hubCaller?: HubCaller; hubStanding?: () => Promise<HubStanding> }) => hubCaller ? {
    fromHub: true,
    recheck: async () => {
      await assertOn(action);
      const standing = hubStanding ? await hubStanding() : 'revoked';
      if (standing === 'revoked') throw new OpenChamberControlError('Hub access was revoked on this computer', 403);
      if (standing === 'agents_off') throw new OpenChamberControlError(AGENTS_OFF.error, 403, { code: AGENTS_OFF.code });
    },
  } : {};

  return { assertOn, hubSave };
};

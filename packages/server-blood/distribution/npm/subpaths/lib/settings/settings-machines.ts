import { z } from 'zod';
import { machineIcon } from '../node-self/machine-icon.js';
import type { sanitizeMachineSettings as Sanitize } from '../../../contracts/lib/settings/settings-machines.js';

const machine = z.object({
  nodeIcon: machineIcon.optional().catch(undefined),
  nodeProjectsRoot: z.string().max(4096).trim().optional().catch(undefined),
  machinePreviewDomain: z.string().max(512).trim().optional().catch(undefined),
});
export const sanitizeMachineSettings: typeof Sanitize = candidate => {
  const { nodeIcon, nodeProjectsRoot, machinePreviewDomain } = machine.parse(candidate);
  return {
    ...(nodeIcon !== undefined && { nodeIcon }),
    ...(nodeProjectsRoot !== undefined && { nodeProjectsRoot }),
    ...(machinePreviewDomain !== undefined && { machinePreviewDomain }),
  };
};

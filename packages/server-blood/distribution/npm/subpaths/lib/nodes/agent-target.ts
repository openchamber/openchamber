import { z } from 'zod';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import type { ControlInput } from '../openchamber-control/contracts.js';

export const automaticTargetError = 'Automatic machine choice is not available to agents. Name the machine or leave target out to run here.';
export const automaticTarget = z.object({ kind: z.literal('auto') });
export function rejectAutomaticTarget(target: ControlInput['target'], detail = '') {
  if (target != null && automaticTarget.safeParse(target).success) throw new OpenChamberControlError(automaticTargetError + detail, 400);
}

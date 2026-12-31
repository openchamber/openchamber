import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/opencode/synthetic-conflict.js';

type Phase = 'first' | 'retry' | 'rotated';
type Failure = 'retry' | 'throw' | 'rotate' | 'aborted';
type Options = API.SyntheticDeliveryOptions;
const next = binding<{
  (options: Options, id: string, phase: Phase, mode: 'sent', result: false | void): API.SyntheticDeliveryOutcome;
  (options: Options, id: string, phase: Phase, mode: 'failed', cause: unknown): Failure;
  (options: Options, id: string, phase: Phase, mode: 'replacement', replacement: string | null): 'rotated' | 'aborted';
}>('core.conflictNext');
export const isSyntheticConflictError = binding<typeof API.isSyntheticConflictError>('core.conflict');
export const formatSyntheticConflictWarning = binding<typeof API.formatSyntheticConflictWarning>('core.conflictWarning');
export const sendSyntheticWithConflictRecovery: typeof API.sendSyntheticWithConflictRecovery = async (
  id, { send, rotateId, isCurrent, now = Date.now, onConflict },
) => {
  const options = { send, rotateId, isCurrent, now, onConflict };
  let phase: Phase = 'first';
  for (;;) {
    try { return next(options, id, phase, 'sent', await send(id)); }
    catch (error) {
      const step: Failure = next(options, id, phase, 'failed', error);
      if (step === 'throw') throw error;
      if (step === 'aborted') return step;
      if (step === 'retry') { phase = step; continue; }
      const replacement = await rotateId?.(id) ?? null;
      const action: 'rotated' | 'aborted' = next(options, id, phase, 'replacement', replacement);
      if (action === 'aborted' || !replacement) return 'aborted';
      id = replacement;
      phase = action;
    }
  }
};

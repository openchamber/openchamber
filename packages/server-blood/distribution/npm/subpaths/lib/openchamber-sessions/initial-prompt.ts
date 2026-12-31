import { binding } from '../../native.js';
import { asControlError } from '../openchamber-control/error.js';
import type * as Prompt from '../../../contracts/lib/openchamber-sessions/initial-prompt.js';

export const promptReceipt = binding<typeof Prompt.promptReceipt>('core.receipt');
export const dispatchInitialPrompt: typeof Prompt.dispatchInitialPrompt = async (selection, prepare, send) => {
  const initial = { ...selection, promptDispatched: false, dispatchedAsCommand: false };
  try {
    await prepare?.();
    return send ? await send() : initial;
  } catch (error) {
    if (!prepare) throw error;
    return { ...initial, promptError: asControlError(error, 'Could not start the prompt').message };
  }
};

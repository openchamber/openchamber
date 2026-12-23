import { asControlError } from '../openchamber-control/error.js';
import type { CommandPosition } from './command-position.js';

export interface InitialPromptResult {
  assignmentId?: string;
  commandPosition?: CommandPosition;
  promptDispatched: boolean;
  dispatchedAsCommand: boolean;
  promptError?: string;
}

export const promptReceipt = ({ assignmentId, promptDispatched, dispatchedAsCommand }: InitialPromptResult) => {
  const receipt: InitialPromptResult = { promptDispatched, dispatchedAsCommand };
  if (assignmentId) receipt.assignmentId = assignmentId;
  return receipt;
};

export const dispatchInitialPrompt = async <Selection>(
  selection: Selection,
  prepare: (() => Promise<void>) | undefined,
  send: (() => Promise<Selection & InitialPromptResult>) | undefined,
): Promise<Selection & InitialPromptResult> => {
  const empty = { ...selection, promptDispatched: false, dispatchedAsCommand: false };
  try {
    await prepare?.();
    return send ? await send() : empty;
  } catch (error) {
    if (!prepare) throw error;
    return { ...empty, promptError: asControlError(error, 'Could not start the prompt').message };
  }
};

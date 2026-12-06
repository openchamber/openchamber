import { asControlError, controlErrorFields } from '../openchamber-control/error.js';

const rejectionTags = new Set<unknown>(['InvalidRequestError', 'SessionNotFoundError', 'LocationNotFoundError', 'ConflictError', 'SkillLoadError', 'CommandNotFoundError']);

type Admission = 'unknown' | 'admitted';
export interface InitialPromptResult {
  promptDispatched: boolean;
  dispatchedAsCommand: boolean;
  promptError?: string;
  promptAdmission?: 'unknown';
}

export const dispatchInitialPrompt = async <Selection>(
  selection: Selection,
  prepare: (() => Promise<void>) | undefined,
  send: ((onAdmission: (state: Admission) => void) => Promise<Selection & InitialPromptResult>) | undefined,
): Promise<Selection & InitialPromptResult> => {
  const empty = { ...selection, promptDispatched: false, dispatchedAsCommand: false };
  let admission: Admission | undefined;
  try {
    await prepare?.();
    if (!send) return empty;
    const result = await send((state) => { admission = state; });
    return prepare && admission === 'unknown' ? { ...result, promptAdmission: 'unknown' } : result;
  } catch (error) {
    if (!prepare) throw error;
    const result = { ...empty, promptDispatched: admission === 'admitted', promptError: asControlError(error, 'Could not start the prompt').message };
    if (admission === 'unknown' && !rejectionTags.has(controlErrorFields(error)?._tag)) {
      return { ...result, promptAdmission: 'unknown' };
    }
    return result;
  }
};

import type { RepositoryReference, SourceControlAPI, SourceControlReadContext } from '@/lib/api/types';

import { newMutationKey } from './mutationKey';
import { mutationTarget } from './updateItemComment';

export type ItemTextWriteAPI = Pick<SourceControlAPI, 'issueUpdate' | 'changeRequestUpdate' | 'discussionUpdate'>;

export const updateRepositoryItemText = async (
    sourceControl: ItemTextWriteAPI,
    context: SourceControlReadContext,
    reference: RepositoryReference,
    text: { title: string; body: string },
): Promise<void> => {
    const payload = { ...context, idempotencyKey: newMutationKey(), target: mutationTarget(reference), ...text };
    if (reference.kind === 'pull') await sourceControl.changeRequestUpdate(payload);
    else if (reference.kind === 'discussion') await sourceControl.discussionUpdate(payload);
    else await sourceControl.issueUpdate(payload);
};

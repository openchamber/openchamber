import { waitCheckOutcomeSchema } from '@openchamber/sdk/schemas';
import { binding } from '../../native.js';
import type { applyCheckResults as Apply } from '../../../contracts/lib/extension-waits/check-results.js';
export type { CheckResultHandlers } from '../../../contracts/lib/extension-waits/check-results.js';

const apply = binding<(...args: [...Parameters<typeof Apply>, typeof waitCheckOutcomeSchema]) =>
  Parameters<typeof Apply>[0]>('waits.apply');
export const applyCheckResults: typeof Apply = async (batch, results, handlers) => {
  const completed = apply(batch, results, handlers, waitCheckOutcomeSchema);
  for (const wait of completed) await handlers.removeCompleted(wait);
};

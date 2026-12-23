import { z } from 'zod';

const updateCheckAnswerSchema = z.object({
  updateAvailable: z.boolean(),
  nextSuggestedCheckInSec: z.number().optional().catch(undefined),
});

export const readUpdateCheckAnswer = async (response: Response) => {
  const answer = updateCheckAnswerSchema.safeParse(await response.json());
  if (!answer.success) return { success: false, error: 'The update service returned an invalid answer' } as const;
  const { updateAvailable, nextSuggestedCheckInSec } = answer.data;
  return { success: true, data: { available: updateAvailable, nextSuggestedCheckInSec } } as const;
};

import { z } from 'zod';

export const supportingFileResponseSchema = z.object({ content: z.string() });

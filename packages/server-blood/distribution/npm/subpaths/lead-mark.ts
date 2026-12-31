import { z } from 'zod';

export const leadMarkSchema = z.object({ at: z.number().finite() });

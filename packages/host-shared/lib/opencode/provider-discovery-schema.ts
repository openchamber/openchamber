import { z } from 'zod';

export const providerDiscoverySchema = z.strictObject({
  format: z.enum(['openai', 'openrouter', 'litellm']),
  path: z.string().regex(/^\/(?![/\\])[^\\\s]*$/u).optional(),
});

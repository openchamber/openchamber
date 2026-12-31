import { z } from 'zod';

export const handoff = z.object({
  text: z.string(), directory: z.string(), title: z.string().optional(), authority: z.string().optional(),
  model: z.string().optional(), agent: z.string().optional(), variant: z.string().optional(),
});
export type Handoff = z.output<typeof handoff>;
export type ProviderReplacement = (owner: string, assignment: Handoff) => Promise<string>;

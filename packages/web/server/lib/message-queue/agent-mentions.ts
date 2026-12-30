import { z } from 'zod';
import { asNonEmptyString } from '../shared/object-guards.js';

const mentions = z.array(z.object({
  name: z.string().trim().min(1),
  source: z.object({ value: z.string().min(1), start: z.number().int().nonnegative(), end: z.number().int().positive() }).optional(),
})).optional();

export interface QueuedAgents {
  agentMention?: string;
  agentMentions?: z.infer<typeof mentions>;
}

export const parseQueuedAgents = z.object({
  agentMentions: z.unknown().optional(),
  agentMention: z.unknown().optional(),
  text: z.string(),
}).transform(({ agentMentions: list, agentMention: legacy, text }): QueuedAgents => {
  const parsed = mentions.safeParse(list);
  if (!parsed.success || parsed.data?.some(({ source }) => source && (
    source.end > text.length || source.end - source.start !== source.value.length || !text.startsWith(source.value, source.start)
  ))) throw new TypeError('invalid agent mentions');
  const first = parsed.data?.[0];
  if (first) return { agentMentions: parsed.data, agentMention: first.name };
  const agentMention = asNonEmptyString(legacy);
  return agentMention ? { agentMention } : {};
}).parse;

export function promptAgents({ agentMentions, agentMention }: QueuedAgents) {
  if (!agentMentions?.length) return agentMention ? [{ name: agentMention }] : [];
  return agentMentions.map(({ name, source }) => ({
    name, ...(source && { mention: { start: source.start, end: source.end, text: source.value } }),
  }));
}

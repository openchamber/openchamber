import { z } from 'zod';
import type { AgentMention } from '@/lib/opencode/model';

export interface QueuedMentions {
    agentMention?: string;
    agentMentions?: AgentMention[];
    skills?: string[];
}

export const serverMentionFields = {
    agentMention: z.string().optional(),
    agentMentions: z.array(z.object({
        name: z.string().min(1),
        source: z.object({ value: z.string(), start: z.number().int().nonnegative(), end: z.number().int().positive() }).optional(),
    })).optional(),
    skills: z.array(z.string()).optional(),
};

export const copyQueuedMentions = (from: QueuedMentions, to: QueuedMentions): void => {
    if (from.agentMentions?.length) to.agentMentions = from.agentMentions;
    const first = from.agentMentions?.[0]?.name ?? from.agentMention;
    if (first) to.agentMention = first;
    if (from.skills?.length) to.skills = from.skills;
};

export const queuedAgentMentions = (item: Pick<QueuedMentions, 'agentMention' | 'agentMentions'>): AgentMention[] | undefined =>
    item.agentMentions?.length ? item.agentMentions : item.agentMention ? [{ name: item.agentMention }] : undefined;

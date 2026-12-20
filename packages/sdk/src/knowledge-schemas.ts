import { z } from 'zod';
import { GUEST_KNOWLEDGE_ID_MAX, GUEST_KNOWLEDGE_LIST_MAX } from './knowledge.ts';
import { envelope } from './wire-schemas.ts';

const knowledgeId = z.string().min(1).max(GUEST_KNOWLEDGE_ID_MAX).refine((value) => Boolean(value.trim()));
const knowledgeProject = z.object({ projectId: knowledgeId }).strict();
const count = z.number().int().nonnegative();
const knowledgeListRequest = knowledgeProject.extend({ plansOffset: count.optional(), todosOffset: count.optional() });
const knowledgePlanRequest = knowledgeProject.extend({ planId: knowledgeId });
const knowledgeSubscription = z.object({ subscriptionId: z.string().min(1).max(128) }).strict();
const knowledgeSnapshot = z.object({
  kind: z.literal('knowledge'),
  projectId: knowledgeId,
  state: z.enum(['loading', 'ready', 'error']),
  plansTotal: count,
  todosTotal: count,
  complete: z.boolean(),
  plans: z.array(z.object({
    id: z.string(),
    title: z.string(),
    source: z.enum(['personal', 'shared']),
    createdAt: z.number(),
    progress: z.object({ done: z.number(), total: z.number() }).nullable(),
    sessionId: z.string().nullable(),
  })).max(GUEST_KNOWLEDGE_LIST_MAX),
  todos: z.array(z.object({
    id: z.string(),
    text: z.string(),
    completed: z.boolean(),
    createdAt: z.number(),
    planId: z.string().nullable(),
    dependsOn: z.array(z.string()),
  })).max(GUEST_KNOWLEDGE_LIST_MAX),
});
const knowledgePlanContent = z.object({
  id: knowledgeId,
  title: z.string(),
  body: z.string(),
});

export const knowledgeResults = [knowledgeSnapshot, knowledgePlanContent] as const;
export const hostKnowledgeMessage = z.object({
  ...envelope,
  type: z.literal('knowledge'),
  payload: knowledgeSubscription.extend({ snapshot: knowledgeSnapshot }),
});

const call = { ...envelope, id: z.string().min(1) };
export const guestKnowledgeMessages = [
  z.object({ ...call, type: z.literal('knowledge-list'), payload: knowledgeListRequest }),
  z.object({ ...call, type: z.literal('knowledge-subscribe'), payload: knowledgeSubscription.extend({ projectId: knowledgeId }) }),
  z.object({ ...call, type: z.literal('knowledge-unsubscribe'), payload: knowledgeSubscription }),
  z.object({ ...call, type: z.literal('knowledge-read-plan'), payload: knowledgePlanRequest }),
  z.object({ ...call, type: z.literal('knowledge-open-plan'), payload: knowledgePlanRequest }),
] as const;

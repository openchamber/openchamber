import { z } from 'zod';
import { parseJsonAnswer } from '../workflows/json-schema.js';

const key = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,95}$/);
const text = z.string().trim().min(1).max(8000);
const model = z.string().max(256).regex(/^[^/#\s]+\/[^#\s]+(?:#[^#\s]+)?$/);
const limit = z.number().int().min(1).max(8);
const role = z.strictObject({
  name: key, model, instructions: text.optional(), limit: limit.optional(),
  target: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('local') }), z.object({ kind: z.literal('auto') }),
    z.object({ kind: z.literal('node'), node: text }),
  ]).optional(),
});
const task = z.strictObject({
  key, brief: text, role: key.default('execute'), dependsOn: z.array(key).max(200).default([]),
  resources: z.array(key).max(32).default([]), acceptance: text.optional(),
});
const tasks = z.array(task).max(200);
const facts = z.array(text).max(32);
const roles = z.array(role).max(32);
export const poolState = z.enum(['running', 'paused', 'stopping', 'stopped', 'done']);
const config = z.strictObject({
  approvedModels: z.array(model).min(1).max(32), roles, limit,
});
export const createInput = config.extend({
  goal: text, roles: roles.default([]), limit: limit.default(2), tasks: tasks.default([]),
});
export const changes = config.partial().extend({
  expectedRevision: z.number().int().optional(), tasks: tasks.optional(), removeRoles: z.array(key).optional(),
});
export const enqueueInput = z.strictObject({ tasks: tasks.min(1) });
export const knowledgeInput = z.strictObject({
  knowledge: facts.default([]), query: z.string().trim().max(512).default(''),
  after: z.number().int().nonnegative().default(0), limit: z.number().int().min(1).max(50).default(20),
});
export const publication = z.object({
  source: key, text, sessionId: z.string().optional(), attempt: z.number().int().positive().optional(),
});
export const answerInput = z.strictObject({ key, answer: text });
export const report = z.strictObject({
  summary: text, evidence: facts.default([]), knowledge: facts.default([]), tasks: tasks.default([]),
  question: text.optional(), target: key.optional(),
});
export const readReport = (answer: string) => report.safeParse(parseJsonAnswer(answer)?.value);
const time = z.number().optional();
const usage = z.object({
  cost: z.number(), input: z.number(), output: z.number(), reasoning: z.number(), cacheRead: z.number(), cacheWrite: z.number(),
});
const spent = z.object({ tokens: z.number(), cost: z.number(), missing: z.boolean() });
const outcomeSchema = z.object({
  state: z.enum(['completed', 'error', 'cancelled']), text: z.string(), errorMessage: z.string(),
});
const attempt = z.object({
  fence: key, profile: role, prompt: z.string(), sessionId: z.string().optional(),
  placed: z.object({ nodeId: z.string(), directory: z.string(), name: z.string() }).optional(),
  admitted: z.boolean().default(false),
  delivered: z.object({ turn: z.string(), outcome: outcomeSchema, usage: usage.nullable().optional() }).optional(),
  claimedAt: time, progressAt: time,
});
export const itemSchema = task.extend({
  state: z.enum(['queued', 'running', 'blocked', 'done', 'cancelled']),
  attempt: attempt.optional(), question: text.optional(), answer: text.optional(),
  summary: text.optional(), evidence: facts.optional(), source: key.optional(),
  machine: z.object({ nodeId: z.string(), name: z.string() }).nullable().optional(),
  sessionId: z.string().optional(), model: model.optional(), attempts: z.number().int().default(0),
  queuedAt: time, startedAt: time, finishedAt: time, spent: spent.optional(),
});
export const poolSchema = config.extend({
  version: z.literal(1), poolId: key, owner: z.string().min(1), directory: z.string().min(1), pid: z.number().int().optional(),
  goal: text, state: poolState,
  revision: z.number().int(), tasks: z.array(itemSchema).max(200),
  knowledge: z.array(publication),
  outbox: z.array(z.object({ id: z.string(), kind: z.enum(['question', 'result']), key: key.optional(), text: z.string() })),
});
export type Pool = z.infer<typeof poolSchema>;
export type Item = Pool['tasks'][number];
export type Usage = z.infer<typeof usage>;
export type Spent = z.infer<typeof spent>;
export type Attempt = z.infer<typeof attempt>;
export type Task = z.infer<typeof task>;
export type Profile = z.infer<typeof role>;

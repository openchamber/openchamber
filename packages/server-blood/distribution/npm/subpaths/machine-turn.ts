import { z } from 'zod';
import { contextLine } from './lib/dispatch-results/context.js';

export const MACHINE_AGENT_PATH = '/api/openchamber/node/workflow-agent';
const id = z.string().min(1).max(200).optional();
const measure = z.number();
export const turnFieldsSchema = z.object({
  turn: z.string().min(1), idleId: id, context: contextLine, requestId: id,
  errorMessage: z.string(), answer: z.object({ value: z.unknown() }).optional(), leftRunning: z.array(z.string()).optional(),
  usage: z.object({
    model: z.string().nullable(),
    usage: z.object({ cost: measure, input: measure, output: measure, reasoning: measure, cacheRead: measure, cacheWrite: measure }),
  }).nullable(),
});

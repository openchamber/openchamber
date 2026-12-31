import { z } from 'zod';
import { binding } from './native.js';
import type * as API from '../contracts/lib/session-lead/actions.js';

const required = z.string().trim().min(1);
export const decisionInput = z.object({
  directionId: required.max(40).optional(), topic: required.max(200), decision: required.max(2000),
  reason: required.max(2000), supersedes: required.optional(),
});
export const pageInput = z.object({ before: z.number().int().positive().optional() });
export const replySchema = z.object({
  answers: z.array(z.object({
    id: required, at: z.number(), question: z.string(), answer: required.optional(), note: required.optional(),
  }).refine(row => row.answer || row.note)).max(12),
  suggestions: z.array(z.object({ item: required, accepted: z.boolean() })).max(3),
});
const placeholder = z.union([z.undefined(), z.null(), z.literal(false), z.literal(''), z.array(z.unknown()).length(0), z.strictObject({})]);
const fields = binding<(action: string, input: Parameters<typeof API.leadFieldError>[1], empty: typeof placeholder, decisions: string[], internal: boolean) => string | null>('lead.fields');
export const leadFieldError = (action: string, input: Parameters<typeof API.leadFieldError>[1], internal = false): string | null =>
  fields(action, input, placeholder, decisionInput.keyof().options, internal);

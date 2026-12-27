import { z } from 'zod';

export const BUDGET_EXAMPLE = 'budget:5000000';
export const CAP_EXAMPLE = 'cap:{tokens:500000000}, cap:{dollars:40}, both together or cap:{off:true}';
export const CAP_CARD = 'set-daily-cap';

const problem = `budget is the number of tokens this work may take, a whole number from 1000, for example ${BUDGET_EXAMPLE}`;
export const budgetInput = z.number(problem).int(problem).min(1000, problem).max(1e12, problem);

export const capInput = z.strictObject({
  tokens: z.number().int().min(1).max(1e13).optional(),
  dollars: z.number().positive().max(1e7).optional(),
  off: z.literal(true).optional(),
}).refine(({ tokens, dollars, off }) => Boolean(off) !== (tokens !== undefined || dollars !== undefined), 'give tokens, dollars or both, or off alone');
export type CapInput = z.infer<typeof capInput>;
const capSchema = z.object({ tokens: z.number().optional(), dollars: z.number().optional() });
export type Cap = z.infer<typeof capSchema>;

const approved = z.object({ cap: capSchema, at: z.number(), by: z.string() });
export const projectSchema = z.object({
  approved: approved.optional(),
  pending: approved.extend({ cap: capSchema.nullable(), runId: z.string() }).optional(),
  told: z.object({ day: z.string(), percent: z.number() }).optional(),
});
export type ProjectBudget = z.infer<typeof projectSchema>;

export const spendSchema = z.object({ tokens: z.number(), cost: z.number() });
export type Spend = z.infer<typeof spendSchema>;
export const NOTHING: Spend = { tokens: 0, cost: 0 };

const stopSchema = z.object({ at: z.number(), limit: z.number(), tokens: z.number(), cost: z.number(), report: z.string().nullable(), told: z.boolean().optional() });
export const entrySchema = z.object({
  id: z.string(), project: z.string(), item: z.string(), owner: z.string(),
  state: z.enum(['open', 'landed', 'dropped']), at: z.number(), startedAt: z.number(),
  source: z.enum(['squad', 'session']), kind: z.string(), area: z.string().optional(), model: z.string().nullable(),
  spent: spendSchema, returned: spendSchema,
  directory: z.string().optional(), machine: z.string().optional(), base: spendSchema.optional(),
  budget: z.number().optional(), warned: z.boolean().optional(), ownWork: z.boolean().optional(), stopped: stopSchema.optional(),
});
export type Entry = z.infer<typeof entrySchema>;
export type Kind = Pick<Entry, 'source' | 'kind' | 'area' | 'model'>;

export interface Limit {
  warn: number;
  stop: number | null;
  from: string;
}
export interface SquadTask extends Kind {
  poolId: string;
  item: string;
  owner: string;
  directory: string;
  fence: string;
  budget?: number | undefined;
  warnedAt: number | undefined;
  spent: Spend;
  report: string | null;
  remote: { id: string; total: Spend; startedAt: number; base: Spend } | null;
}

export const million = (value: number) => {
  if (value >= 1e9) return `${(value / 1e9).toFixed(1)}B`;
  if (value >= 1e6) return `${(value / 1e6).toFixed(1)}M`;
  return value >= 1e3 ? `${Math.round(value / 1e3)}k` : String(Math.round(value));
};
export const spendText = ({ tokens, cost }: Spend) => `${million(tokens)} tokens${cost ? `, $${cost.toFixed(2)}` : ''}`;
export const capText = ({ tokens, dollars }: Cap) => [
  ...(tokens === undefined ? [] : [`${million(tokens)} tokens`]), ...(dollars === undefined ? [] : [`$${dollars}`]),
].join(' or ');
export const plus = (a: Spend, b: Spend): Spend => ({ tokens: a.tokens + b.tokens, cost: a.cost + b.cost });
export const minus = (a: Spend, b: Spend): Spend => ({ tokens: Math.max(0, a.tokens - b.tokens), cost: Math.max(0, a.cost - b.cost) });

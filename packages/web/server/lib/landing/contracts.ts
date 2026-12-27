import { z } from 'zod';

export const RETURNS_ALLOWED = 2;
const EXAMPLE_MESSAGE = 'fix(chat): keep the draft on a failed send';
export const landExample = (directory = '/absolute/path/of/your/copy', message = EXAMPLE_MESSAGE, args: string[] = []) =>
  `land:{directory:${JSON.stringify(directory)},message:${JSON.stringify(message)}${args.length ? `,args:${JSON.stringify(args)}` : ''}}`;
export const LAND_EXAMPLE = landExample();

const plain = z.string().trim().min(1).refine((value) => !/[\p{C}\p{Zl}\p{Zp}]/u.test(value), 'Keep it on one line, without control or invisible characters');
const command = plain.max(200, 'Keep a command under 200 characters, so the user can read all of it before turning it on. Put longer ones in a script in the repository');

export const landInput = z.strictObject({
  directory: z.string().trim().min(1).max(1000).describe('Absolute path of the copy that holds your changes'),
  message: z.string().trim().min(1).max(5000).refine((value) => value !== EXAMPLE_MESSAGE, 'That is the message of the example. Say what your own change does').describe('The commit message'),
  args: z.array(z.string().max(1000)).max(32).optional().describe('Extra arguments for the project\'s own landing command, one entry each'),
  proof: z.literal('lead').optional().describe('"lead" when the one who runs you has to judge the work before it lands'),
});
export type LandInput = z.infer<typeof landInput>;

export const landError = (error: z.ZodError) => `land is not right: ${error.issues[0]?.path.join('.') || 'land'}: ${error.issues[0]?.message ?? 'unreadable'}. It takes directory and message, for example ${LAND_EXAMPLE}.`;

export const settingsSchema = z.strictObject({
  branch: plain.max(120).regex(/^[A-Za-z0-9_][A-Za-z0-9._/-]*$/, 'Name a local branch, such as main'),
  proof: command.optional(),
  command: command.optional(),
  minutes: z.number().int().min(1).max(240).default(30),
  copies: plain.max(240).refine((value) => value.startsWith('/'), 'Give the absolute path of the folder').optional(),
  parallel: z.number().int().min(1).max(8).default(1),
}).refine(({ parallel, command: own }) => parallel === 1 || own, 'parallel is only for a landing command of the project, whose own queue keeps the order');
export type LandingSettings = z.infer<typeof settingsSchema>;

const approved = z.object({ settings: settingsSchema, at: z.number(), by: z.string() });
export const projectSchema = z.object({
  approved: approved.optional(),
  pending: approved.extend({ runId: z.string() }).optional(),
});
export type ProjectLanding = z.infer<typeof projectSchema>;

export const LANDING_STATES = ['judge', 'queued', 'proving', 'landing', 'landed', 'returned', 'decision', 'unsubmitted', 'dropped', 'closed'] as const;
export type LandingState = typeof LANDING_STATES[number];
export const OPEN_STATES: readonly LandingState[] = ['judge', 'queued', 'proving', 'landing', 'returned', 'decision', 'unsubmitted'];

const note = z.object({ id: z.string(), to: z.string(), text: z.string() });
export const recordSchema = z.object({
  id: z.string(), project: z.string(), item: z.string(), owner: z.string(), state: z.enum(LANDING_STATES), at: z.number(),
  worker: z.string().nullable(), title: z.string(), directory: z.string(),
  message: z.string(), args: z.array(z.string()), submitted: z.number(), byLead: z.literal(true).optional(),
  snapshot: z.string().nullable(), tree: z.string().nullable(),
  returns: z.number(), runs: z.number(), turns: z.number(),
  why: z.string().optional(), log: z.string().optional(),
  proven: z.object({ tip: z.string(), commit: z.string() }).optional(),
  startTips: z.array(z.string()).optional(),
  child: z.object({ pid: z.number(), start: z.string().nullable() }).optional(),
  commit: z.string().optional(), endedAt: z.number().optional(),
  asked: z.number().optional(), told: z.string().optional(),
  outbox: z.array(note).default([]),
});
export type LandingRecord = z.infer<typeof recordSchema>;

export const copiesSchema = z.object({
  at: z.number(), total: z.number(),
  changed: z.array(z.object({ path: z.string(), touched: z.number() })),
});
export type CopiesScan = z.infer<typeof copiesSchema>;

export const isSquadItem = (item: string) => item.startsWith('squad_');
export const squadItem = (item: string) => {
  const cut = item.indexOf('/');
  return { squad: item.slice(0, cut), key: item.slice(cut + 1) };
};

import { z } from 'zod';
import { binding } from '../../native.js';
import { contextLine } from '../dispatch-results/context.js';
import { parseJsonAnswer } from '../workflows/json-schema.js';
import { artifactInputs, storedArtifacts } from './artifacts.js';
import { rejectAutomaticTarget } from '../nodes/agent-target.js';
import type { JsonValue } from '../shared/json-values.js';

const key = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,95}$/);
const model = z.string().max(256).regex(/^[^/#\s]+\/[^#\s]+(?:#[^#\s]+)?$/);
const text = z.string().trim().min(1).max(8000);
const title = z.string().trim().max(160).optional().catch(undefined);
const worker = key.optional();
const positive = z.number().int().positive();
const index = z.number().int().nonnegative();
const limit = z.number().int().min(1).max(32);
const resources = z.array(key).max(32).default([]);
const target = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('local') }), z.object({ kind: z.literal('auto') }), z.object({ kind: z.literal('node'), node: text }),
]).optional();
const profile = z.strictObject({ name: key, model, worker, target, instructions: text.optional(), limit: limit.optional() });
const task = z.strictObject({
  key, brief: text, authority: text.optional(), role: key.default('execute'), dependsOn: z.array(key).max(200).default([]),
  dependencyConditions: z.record(key, z.enum(['result', 'pass', 'accepted'])).optional(), title, worker, resources,
  acceptance: text.optional(), requireAcceptance: z.boolean().optional(),
  phases: z.array(z.strictObject({ name: key, brief: text, resources })).min(1).max(16).optional(),
  verifies: key.optional(), maxRework: z.number().int().min(0).max(8).optional(),
  followUp: z.strictObject({ squadId: key, key, attempt: positive, findingId: key }).optional(),
});
export const taskDefinition = task.strip();
const patch = task.partial().extend({ key });
const tasks = z.array(task).max(200);
const facts = z.array(text).max(32);
const teamFact = z.strictObject({ team: z.literal(true), key, text });
const roles = z.array(profile.extend({ target: z.preprocess(value => {
  rejectAutomaticTarget(value, ' Change target in the squad role.');
  return value;
}, z.discriminatedUnion('kind', [z.object({ kind: z.literal('local') }), z.object({ kind: z.literal('node'), node: text })]).optional()) })).max(32);
export const poolState = z.enum(['running', 'paused', 'stopping', 'stopped', 'done']);
const config = z.strictObject({ approvedModels: z.array(model).min(1).max(32), roles, limit, title });
export const createInput = config.extend({
  goal: text, authority: text.optional(), roles: roles.default([]), limit: limit.default(8), tasks: tasks.default([]),
});
export const assignment = z.strictObject({ outcome: text, authority: text });
export const changes = config.partial().extend({
  outcome: text.optional(), authority: text.optional(),
  expectedRevision: z.number().int().optional(), tasks: z.array(patch).max(200).optional(), removeRoles: z.array(key).optional(),
});
export const enqueueInput = z.strictObject({ tasks: tasks.min(1) });
export const knowledgeInput = z.strictObject({
  team: z.literal(true).optional(), key: key.optional(),
  knowledge: facts.default([]), query: z.string().trim().max(512).default(''), after: index.default(0),
  limit: z.number().int().min(1).max(50).default(20),
});
export const publication = z.object({ source: key, text, sessionId: z.string().optional(), attempt: positive.optional() });
const help = z.strictObject({ key, attempt: positive, reason: text.max(7800) });
const ownerHelp = help.partial({ attempt: true });
const helper = task.pick({ key: true, title: true, brief: true, authority: true, role: true, resources: true, acceptance: true });
export const answerInput = z.union([
  z.strictObject({ key, answer: text }), ownerHelp.extend({ decision: z.literal('decline') }),
  ownerHelp.extend({ decision: z.literal('approve'), title, helper: helper.optional() }),
]);
export const decisionInput = z.strictObject({ key, reason: text });
const decision = z.enum(['retry', 'cancel', 'finish', 'close']);
export const resolutionInput = decisionInput.extend({ decision, attempt: index.default(0), dependents: z.enum(['start', 'cancel']).optional() });
export const outcome = z.enum(['pass', 'fail', 'partial', 'blocked', 'ready']);
const findings = z.array(z.strictObject({ id: key, title: text.max(160), detail: text })).max(64)
  .refine(rows => new Set(rows.map(row => row.id)).size === rows.length, 'Give each finding a unique id');
const flag = z.boolean().optional();
const conclusion = z.strictObject({
  conclusion: z.enum(['met', 'partly', 'not met']), remaining: text.optional(), decision: text.optional(),
});
export const unitResult = conclusion.extend({
  closures: z.array(z.object({ key, reason: text })).max(200).optional(),
  summary: text, evidence: facts, at: z.number(), source: z.enum(['coordinator', 'records']),
});
const choice = z.union([
  z.strictObject({ key, answer: text }),
  help.extend({ decision: z.literal('approve'), title }),
  help.extend({ decision: z.literal('decline') }),
  decisionInput.extend({ decision: z.enum(['accept', 'rework', 'close', 'cancel', 'retry']), dependents: z.enum(['start', 'cancel']).optional() }),
]);
export const report = z.strictObject({
  decisions: z.array(choice).max(200).optional(), result: conclusion.optional(),
  summary: text, evidence: facts.default([]), knowledge: facts.default([]), tasks: tasks.default([]),
  question: text.optional(), target: key.optional(), outcome: outcome.optional(), findings: findings.optional(),
  state: z.enum(['progress', 'waiting', 'done', 'failed', 'needs-decision']).optional(),
  waitingFor: text.optional(), waitingOn: z.array(text).max(64).optional(), minutes: positive.max(1440).optional(), waitOver: flag,
});
export const helpPrefix = '[squad-help]';
const workerFields = report.extend({
  help: z.strictObject({ task: text.max(3900), title, reason: text.max(3900) }).optional(),
  artifacts: artifactInputs.optional(), knowledge: z.array(z.union([text, teamFact])).max(32).optional(), tasks: tasks.optional(),
});
const issues = binding<(entry: z.infer<typeof workerFields>) => string[]>('pools.issues');
export const workerReport = workerFields.superRefine((entry, ctx) => {
  for (const message of issues(entry)) ctx.addIssue({ code: 'custom', message });
});
export const readWorkerReport = (raw: JsonValue) => {
  const choices = z.object({ decisions: z.array(z.object({ key: z.string(), dependents: z.unknown().optional() })) }).safeParse(raw);
  const invalid = choices.data?.decisions.find(d => d.dependents !== undefined && d.dependents !== 'start' && d.dependents !== 'cancel');
  if (invalid) throw new Error(`For ${invalid.key}, repeat openchamber_report with dependents:"start" to use this result or "cancel" to drop dependent work.`);
  const parsed = workerReport.parse(raw);
  if (!parsed.question?.startsWith(helpPrefix)) return parsed;
  const { question, ...rest } = parsed;
  return workerReport.parse({ ...rest, help: { task: question.slice(helpPrefix.length), reason: parsed.summary } });
};
export const readReport = (answer: string) => report.safeParse(parseJsonAnswer(answer)?.value);
const saved = report.extend({ leftRunning: z.array(z.string()).optional(), artifacts: storedArtifacts.optional(), requestedTask: text.optional(), requestedTitle: title });
const time = z.number().optional();
const optional = z.string().optional();
const yes = z.literal(true).optional();
const usage = z.object({
  cost: z.number(), input: z.number(), output: z.number(), reasoning: z.number(), cacheRead: z.number(), cacheWrite: z.number(),
});
const spent = z.object({ tokens: z.number(), cost: z.number(), missing: z.boolean() });
const result = z.object({
  state: z.enum(['completed', 'error', 'cancelled']), text: z.string(), errorMessage: z.string(), idleId: optional, context: contextLine, leftRunning: z.array(z.string()).optional(),
});
const placed = z.object({ nodeId: z.string(), directory: z.string(), name: z.string() }).optional();
const sessionBinding = z.object({ sessionId: z.string(), placed, model, idleId: z.string(), baseline: spent.optional(), target });
export const intervalSchema = z.object({
  requestedHelp: yes, attempt: z.number().int(), worker, model, startedAt: time, finishedAt: time, sessionId: optional,
  machine: optional, machineId: optional, phase: key.optional(), reason: text.optional(), spent: spent.optional(),
  outcome: outcome.optional(), context: contextLine,
});
const resolution = z.object({ decision: z.preprocess(value => value === 'limit' ? 'retry' : value, decision), reason: text });
const reports = { report: saved.optional(), updates: z.array(saved).optional() };
const attempt = z.object({
  idleSince: time, parked: flag, jobRunning: flag, questionAnswered: yes,
  providerStall: z.object({ since: z.number(), at: z.number(), error: z.string().optional(), continuation: z.string().optional() }).optional(),
  requestedHelp: yes, fence: key, profile, prompt: z.string(), sessionId: optional, placed, worker, afterIdleId: optional,
  baseline: spent.optional(), ...reports, reportRequired: flag, reportIds: z.array(z.string()).optional(),
  admitted: z.boolean().default(false), knowledgeAfter: index.optional(),
  delivered: z.object({ turn: z.string(), outcome: result, usage: usage.nullable().optional() }).optional(),
  claimedAt: time, progressAt: time, waitSince: time, lastOutputAt: time, stallAt: time, stalls: time, resolution: resolution.optional(),
});
export const itemSchema = taskDefinition.extend({
  providerRetry: z.enum(['resume', 'fresh']).optional(),
  continuation: z.string().optional(),
  batch: z.number().int().positive().optional(),
  firstEnding: z.object({ state: z.enum(['finished', 'failed', 'stopped', 'silent', 'partial', 'blocked']), reason: z.string().optional() }).optional(),
  extraCorrections: index.max(3).optional(),
  messageDepth: positive.optional(), replyTo: key.optional(), replyAttempt: positive.optional(),
  state: z.enum(['queued', 'running', 'blocked', 'done', 'cancelled']), attempt: attempt.optional(), question: text.max(18000).optional(),
  answer: text.optional(), summary: text.optional(), evidence: facts.optional(), source: key.optional(),
  machine: z.object({ nodeId: z.string(), name: z.string() }).nullable().optional(),
  sessionId: optional, model: model.optional(), attempts: z.number().int().default(0), queuedAt: time, startedAt: time,
  finishedAt: time, spent: spent.optional(), accepted: flag, closed: text.optional(), outcome: outcome.optional(),
  findings: findings.optional(), artifacts: storedArtifacts.optional(), linkedFinding: findings.element.optional(),
  history: z.array(intervalSchema.extend({ ...reports, lastReply: optional })).optional(),
  phaseIndex: index.optional(), reworks: index.optional(), escalated: flag, continueAfterQuestion: flag, legacyVerify: flag,
  reason: text.optional(), decisions: z.array(z.object({ at: z.number(), by: z.string(), reason: text, attempt: z.number(), action: key })).optional(),
});
export const messageInput = z.strictObject({
  to: z.union([z.strictObject({ agent: key }), z.strictObject({ task: key }), z.strictObject({ role: key }),
    z.strictObject({ group: key }), z.strictObject({ tasks: z.array(key).min(1).max(200) })]),
  text: z.string().trim().min(1).max(4000),
});
export const poolMessage = messageInput.extend({
  peer: z.object({ squadId: key, title: text, incoming: z.boolean(), answered: z.boolean().optional(), seen: z.boolean().optional(),
    sourceId: z.number().int().positive().optional(), leadReceipt: text.optional() }).optional(),
  id: positive, at: z.number(), from: key, recipients: z.array(key), senderTask: key.optional(), senderAttempt: time,
  pending: z.array(key), addressed: z.array(z.object({ key, attempt: index })).optional(), wakeDepth: index.optional(),
});
export const poolMessages = z.array(poolMessage).default([]);
export const poolSchema = config.extend({
  roles: z.array(profile).max(32),
  authority: text.optional(), instructions: z.array(text).optional(),
  requests: z.array(assignment.extend({
    batch: z.number().int().positive(), result: unitResult.optional(),
    emptyPasses: z.number().int().nonnegative().optional(), passPending: z.boolean().optional(),
    demand: z.string().optional(), passMessage: z.number().optional(), instruction: z.string().optional(), memberEvent: z.boolean().optional(),
    rejected: z.number().int().nonnegative().optional(),
    passes: z.number().optional(),
  })).optional(),
  batches: z.array(z.object({ batch: z.number(), outcome: text, authority: text.optional(), result: unitResult.optional() })).optional(),
  result: unitResult.optional(), changedInstructions: z.boolean().optional(),
  roster: z.string().optional(), questionAttempt: z.number().optional(),
  peerQuestion: z.boolean().optional(), messageRevision: z.number().optional(),
  inheritedRoles: z.array(key).optional(),
  stoppedTasks: z.array(z.object({ key, question: text.optional() })).optional(),
  version: z.literal(1), poolId: key, owner: z.string().min(1), directory: z.string().min(1), pid: z.number().int().optional(),
  goal: text, state: poolState, closedAt: time, explicitVerification: yes, bindings: z.array(sessionBinding.extend({ name: z.string() })).optional(),
  revision: z.number().int(), tasks: z.array(itemSchema).max(400), knowledge: z.array(publication),
  knowledgeNewest: index.optional(), messages: poolMessages,
  outbox: z.array(z.object({ id: z.string(), kind: z.enum(['question', 'result', 'stall']), key: key.optional(), text: z.string(), stoppingSquad: key.optional() })),
});

export type Report = z.infer<typeof saved>;
export type Pool = z.infer<typeof poolSchema>;
export type Item = Pool['tasks'][number];
export type Usage = z.infer<typeof usage>;
export type Spent = z.infer<typeof spent>;
export type Attempt = z.infer<typeof attempt>;
export type Task = z.infer<typeof task>;
export type Profile = z.infer<typeof profile>;

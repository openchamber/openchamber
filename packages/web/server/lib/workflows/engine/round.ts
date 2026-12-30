import { z } from 'zod';
import { createMessageId } from '../../dispatch-results/runtime.js';
import { OpenChamberControlError } from '../../openchamber-control/error.js';
import { formatSyntheticConflictWarning, sendSyntheticWithConflictRecovery } from '../../opencode/synthetic-conflict.js';
import type { AgentOptions, WorkflowInput, WorkflowRuntimeOptions } from '../contracts.js';
import type { WorkflowRun } from '../store.js';

const key = z.string().regex(/^[a-zA-Z0-9_.:-]{1,100}$/);
const group = z.strictObject({
  lane: z.enum(['light', 'edit']),
  agent: key,
  model: z.string().regex(/^[^\s/#]+\/[^\s#]+(?:#[^\s#]+)?$/).max(160),
  keys: z.array(key).min(1).max(200),
});
const page = z.union([group, z.strictObject({ parts: z.array(group).min(1).max(4) })]);
const parts = (item: z.infer<typeof page>) => 'parts' in item ? item.parts : [item];
const size = (item: z.infer<typeof page>) => parts(item).reduce((n, part) => n + part.keys.length, 0);
const plan = z.array(page).min(1).max(8).refine(groups => {
  if (groups.some(item => size(item) > 200)) return false;
  const keys = groups.flatMap(parts).flatMap(item => item.keys);
  return new Set(keys).size === keys.length;
});
const outcomes = z.array(z.tuple([z.number().int().positive(), z.enum([
  'merged', 'draft', 'skip', 'decline', 'close', 'waiting', 'red', 'blocked', 'decision', 'evidence',
  'deferred', 'push', 'merge', 'unfinished',
])]));
const rosterArgs = z.object({ roster: z.array(z.string().regex(/^[1-9]\d*:/)) });
export const roundSchema = z.object({
  plan,
  released: z.array(key).max(1600),
  closed: z.boolean(),
  outcomes: outcomes.optional(),
  notice: z.object({ sequence: z.number().int(), id: z.string(), at: z.number(), delivered: z.boolean(),
    jobs: z.array(key) }).optional(),
});
const updateSchema = z.strictObject({
  release: z.array(key).max(8).optional(),
  read: z.array(key).max(8).optional(),
  close: z.boolean().optional(),
  outcomes: outcomes.optional(),
  needs: z.strictObject({ sequence: z.number().int().positive(), jobs: z.array(key).min(1).max(200) }).optional(),
});

type Round = z.infer<typeof roundSchema>;
const refuse = (message: string): never => { throw new OpenChamberControlError(message, 400); };

export const readRound = (value: WorkflowInput['roundPlan'], limit: number): Round => {
  const parsed = plan.safeParse(value);
  if (!parsed.success || parsed.data.some(item => size(item) > limit)) {
    return refuse(`A round needs 1 to 8 groups of up to ${limit} unique keys with an agent and model`);
  }
  return { plan: parsed.data, released: [], closed: false };
};

export const roundBudget = (round: Round) => round.plan.reduce((sum, item) => sum + size(item), 0);
export const roundDescription = (round: Round) =>
  `Up to ${roundBudget(round)} calls: ${round.plan.flatMap(parts).map(item => `${item.keys.length} ${item.agent} (${item.model})`).join(', ')}.`;

export const checkRoundCall = (round: Round, options: AgentOptions) => {
  const id = options.id;
  const approved = id && round.plan.flatMap(parts).find(item => item.keys.includes(id));
  if (!approved || !round.released.includes(id) || options.model !== approved.model
    || options.agent !== approved.agent || options.target || options.forkFrom) {
    refuse('Agent call outside the approved round');
  }
};

export const createRoundQueue = (run: WorkflowRun, persist: (run: WorkflowRun) => Promise<void>) => {
  let committed = run.round;
  const waiters = new Map<number, (value: string | null) => void>();
  const rotatedNotices = new Set<number>();
  let saving = false;
  const next = async (index: number) => {
    if (!committed || !Number.isSafeInteger(index) || index < 0 || index >= roundBudget(committed) + 8
      || waiters.has(index) || waiters.size >= 8) return refuse('Invalid round cursor');
    if (index < committed.released.length || committed.closed) return committed.released[index] ?? null;
    return new Promise<string | null>(resolve => waiters.set(index, resolve));
  };
  const advance = async (raw: WorkflowInput['args'], post: WorkflowRuntimeOptions['postSynthetic'], now: number) => {
    const parsed = updateSchema.safeParse(raw);
    if (!committed || !parsed.success) return refuse('Expected round keys or close');
    if (saving) throw new OpenChamberControlError('A round update is being saved', 409);
    const { release = [], read = [], close = false, needs } = parsed.data;
    const previous = committed;
    const results = parsed.data.outcomes;
    if (results) {
      const parsedArgs = rosterArgs.safeParse(run.args);
      const numbers = new Set(results.map(([n]) => String(n)));
      if (!close || release.length || !parsedArgs.success || numbers.size !== results.length
        || parsedArgs.data.roster.length !== numbers.size
        || !parsedArgs.data.roster.every(entry => numbers.delete(entry.slice(0, entry.indexOf(':'))))) {
        return refuse('Expected one outcome per approved PR at close');
      }
    }
    if (needs) {
      if (previous.closed || !run.parentSessionId || release.length || close || read.length
        || needs.jobs.some(job => !previous.released.includes(job))) return refuse('Expected released round jobs');
      const last = previous.notice;
      if (needs.sequence > (last?.sequence ?? 0) + 1) return refuse('Invalid notice sequence');
      if (last && needs.sequence <= last.sequence && last.delivered) return { state: run.state, agents: [], notified: true };
      if (last && needs.sequence !== last.sequence && (!last.delivered || now - last.at < 60_000)) {
        return { state: run.state, agents: [], notified: false };
      }
      let currentNotice = last?.sequence === needs.sequence ? last
        : { sequence: needs.sequence, id: createMessageId(now), at: now, delivered: false, jobs: needs.jobs };
      const parentSessionId = run.parentSessionId;
      saving = true;
      try {
        let activeRound = { ...previous, notice: currentNotice };
        run.round = activeRound;
        await persist(run);
        committed = activeRound;
        const delivered = await sendSyntheticWithConflictRecovery(currentNotice.id, {
          now: () => now,
          send: (id) => post(parentSessionId, {
            id, description: 'Round needs a decision', delivery: 'steer', resume: true,
            metadata: { source: 'openchamber-round-decision', runId: run.id, name: run.name, state: run.state },
            text: `Round ${run.name} (${run.id}) needs a decision or permission. Check the coordinator status and journal for these job IDs: ${currentNotice.jobs.join(', ')}. Other work continues.`,
          }),
          rotateId: rotatedNotices.has(currentNotice.sequence) ? undefined : async () => {
            const replacement = { ...currentNotice, id: createMessageId(now) };
            const nextRound = { ...activeRound, notice: replacement };
            run.round = nextRound;
            try { await persist(run); } catch (error) { run.round = activeRound; throw error; }
            activeRound = nextRound;
            committed = activeRound;
            currentNotice = replacement;
            rotatedNotices.add(currentNotice.sequence);
            return replacement.id;
          },
          onConflict: (event) => console.warn(formatSyntheticConflictWarning('workflows-round', { sessionID: parentSessionId, entityId: run.id }, event)),
        }).then((outcome) => outcome !== 'aborted', () => false);
        if (!delivered) return { state: run.state, agents: [], notified: false };
        rotatedNotices.delete(currentNotice.sequence);
        activeRound = { ...activeRound, notice: { ...currentNotice, delivered: true } };
        run.round = activeRound;
        await persist(run);
        committed = activeRound;
        return { state: run.state, agents: [], notified: true };
      } catch (error) {
        run.round = committed;
        throw error;
      } finally {
        saving = false;
      }
    }
    const added = [...new Set(release)].filter(id => !previous.released.includes(id));
    const assignments = previous.plan.flatMap(parts);
    if (added.some(id => !assignments.some(item => item.keys.includes(id))) || (added.length && (close || previous.closed))) {
      return refuse('Cannot extend the approved round');
    }
    if (added.length) {
      const finished = new Set(run.agents.filter(a => a.state === 'completed' || a.state === 'failed' || a.state === 'stopped').map(a => a.callName));
      const pending = new Set([...previous.released, ...added].filter(id => !finished.has(id)));
      const edits = assignments.filter(item => item.lane === 'edit')
        .reduce((sum, item) => sum + item.keys.filter(id => pending.has(id)).length, 0);
      if (edits > 2 || pending.size - edits > 6) return refuse('Round lane full');
    }
    if (added.length || (close && !previous.closed)) {
      saving = true;
      run.round = { ...previous, released: [...previous.released, ...added], closed: close, outcomes: results };
      try {
        await persist(run);
        committed = run.round;
      } catch (error) {
        run.round = previous;
        throw error;
      } finally {
        saving = false;
      }
      for (const [index, resolve] of waiters) {
        if (index >= committed.released.length && !committed.closed) continue;
        waiters.delete(index);
        resolve(committed.released[index] ?? null);
      }
    }
    const agents = run.agents.filter(record => record.callName && read.includes(record.callName))
      .map(({ callName, state, result, error }) => ({ job: callName, state, result: state === 'completed' ? result : undefined, error }));
    return { state: run.state, agents };
  };
  return { next, advance };
};

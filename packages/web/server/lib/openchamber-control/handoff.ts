import { z } from 'zod';
import type { ControlInput } from './contracts.js';
import { OpenChamberControlError } from './error.js';

const handoff = z.object({
  outcome: z.string().trim().min(1), authority: z.string().trim().min(1),
  prompt: z.undefined().optional(), brief: z.undefined().optional(),
});
const sessionHandoff = handoff.extend({ prompt: z.string().trim().optional() });
const fields = z.record(z.string(), z.unknown());
const taskList = z.array(z.unknown());

type AssignmentFields = Pick<ControlInput, 'outcome' | 'authority' | 'prompt'>;

function assignment(input: AssignmentFields, where: string, previous: 'prompt' | 'brief') {
  const parsed = handoff.safeParse(input);
  if (!parsed.success) {
    throw new OpenChamberControlError(`${where}: give outcome (what must be true and why) and authority (what the worker decides independently) in place of ${previous}.`, 400);
  }
  return parsed.data;
}

export function prepareHandoff(action: string, input: ControlInput, lead: boolean): ControlInput {
  if (action === 'session.create') {
    const given = input.outcome !== undefined || input.authority !== undefined;
    if (given && input.ownWork === false) throw new OpenChamberControlError('outcome and authority conflict with ownWork:false', 400);
    if (!given && (!lead || input.ownWork !== true)) return input;
    const parsed = sessionHandoff.safeParse(input);
    if (!parsed.success) throw new OpenChamberControlError('session.create: give outcome and authority. An optional prompt adds context.', 400);
    const { outcome, authority, prompt: context } = parsed.data;
    const prompt = `Outcome: ${outcome}\n\nYou decide: ${authority}` + (context ? `\n\nContext: ${context}` : '');
    return { ...input, ownWork: input.ownWork ?? true, authority, prompt };
  }
  if (!['squad.create', 'squad.enqueue', 'squad.configure', 'squad.answer'].includes(action)) return input;
  const squad = fields.safeParse(input.squad).data;
  if (!squad) return input;
  const task = (spec: z.infer<typeof fields>, where: string) => {
    if (action === 'squad.configure' && spec.brief === undefined) {
      if (spec.outcome !== undefined) {
        spec.brief = spec.outcome;
        delete spec.outcome;
      }
      return spec;
    }
    if ((!lead || action === 'squad.configure' && spec.brief === undefined) && spec.outcome === undefined && spec.authority === undefined) return spec;
    const { outcome, authority } = assignment(spec, where, 'brief');
    delete spec.outcome;
    return { ...spec, brief: outcome, authority };
  };
  const tasks = taskList.safeParse(squad.tasks).data;
  if (tasks) squad.tasks = tasks.map((value, i) => {
    const spec = fields.safeParse(value).data;
    return spec ? task(spec, `squad.tasks[${i}]`) : value;
  });
  const helper = fields.safeParse(squad.helper).data;
  if (helper) squad.helper = task(helper, 'squad.helper');
  return { ...input, squad };
}

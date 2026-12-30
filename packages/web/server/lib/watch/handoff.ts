import { z } from 'zod';
import { parseNodeKey } from '../nodes/paths.js';
import type { ControlInput } from '../openchamber-control/contracts.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { isRecord, isString } from '../shared/guards.js';
import { parseInput, storedChoice, wakeChoice, type WakeChoice } from './contracts.js';
import type { createWatchRuntime } from './runtime.js';

const receipt = z.object({
  sessionId: z.string(), directory: z.string().optional(), promptDispatched: z.literal(true),
  resultDelivery: z.object({ status: z.string() }).optional(),
});
const taskList = z.array(z.unknown());
type Watch = Pick<ReturnType<typeof createWatchRuntime>, 'started' | 'validateGroup' | 'reports' | 'cursor'>;
type AssignmentReceipt = { resultDelivery?: unknown; squadId?: unknown };

export function prepareWake(action: string, input: ControlInput, owner: string | undefined, lead: boolean, watch?: Watch) {
  const session = ['session.create', 'session.send', 'session.fork'].includes(action);
  const squad = action === 'squad.create' || action === 'squad.enqueue' || action === 'squad.resume';
  const choice = (value: ControlInput['wakeOnDone']): WakeChoice | undefined => {
    if (!lead || !owner) throw new OpenChamberControlError('wakeOnDone needs a lead.', 400);
    if (!watch) throw new OpenChamberControlError('Team alarms are unavailable.', 503);
    return value === false ? undefined : parseInput((session ? storedChoice : wakeChoice).safeParse(value));
  };
  if (action === 'lead.wake') return { input, assigned: () => {}, cancel: () => {}, bind: undefined };
  if (input.wakeOnDone !== undefined && !session && !squad) throw new OpenChamberControlError('Use wakeOnDone on a session or squad assignment.', 400);
  const background = session && input.wait !== true && input.returnResult !== false && isString(input.prompt) && input.prompt.trim()
    && (action !== 'session.create' || input.ownWork === true || input.returnResult === true)
    && (action !== 'session.send' || input.sessionId !== owner);
  const defaultWake = lead && watch && (squad || background);
  const requested = input.wakeOnDone === undefined ? defaultWake ? true : undefined : input.wakeOnDone;
  const selected = requested === undefined ? undefined : choice(requested);
  const alarm = session ? selected : undefined;
  const subscription = background && requested === false ? false : selected;
  if (input.wakeOnDone !== undefined) {
    input = { ...input };
    delete input.wakeOnDone;
  }
  if (alarm || (background && requested === false)) {
    if (input.wait === true || input.returnResult === false) throw new OpenChamberControlError('wakeOnDone needs background result delivery.', 400);
    input = { ...input, returnResult: true };
  }
  if (squad && isRecord(input.squad)) {
    const tasks = taskList.safeParse(input.squad.tasks).data?.map(task => {
      if (!isRecord(task)) return task;
      const { wakeOnDone: _ignored, ...rest } = task;
      return rest;
    });
    if (tasks) input = { ...input, squad: { ...input.squad, tasks } };
  }
  if (owner && alarm?.group) watch?.validateGroup(owner, [alarm]);
  const cursor = session && subscription !== undefined && owner ? watch?.cursor(owner) : undefined;
  let bound = false;
  let rollback: (() => void) | undefined;
  const bind = (id: string, after?: number) => {
    if (!owner || !watch || bound || subscription === undefined) return;
    const assignments: { item: string; choice: WakeChoice | false }[] = [{ item: id, choice: subscription }];
    bound = true;
    if (selected?.group) watch.validateGroup(owner, [selected]);
    rollback = after === undefined ? watch.started(owner, assignments) : watch.started(owner, assignments, after);
  };
  const cancel = () => rollback?.();
  const assigned = (result: AssignmentReceipt) => {
    if (!lead || !owner || !watch) return;
    if (session) {
      const sent = receipt.safeParse(result).data;
      if (!sent || sent.resultDelivery?.status === 'not-scheduled') return cancel();
      if (!sent.resultDelivery && !alarm) return;
      const node = sent.directory ? parseNodeKey(sent.directory) : null;
      const item = node ? `${node.nodeId}:${sent.sessionId}` : sent.sessionId;
      if (subscription !== undefined) bind(item, cursor);
      else watch.started(owner);
      if (isRecord(result.resultDelivery)) {
        result.resultDelivery.note = `Read reports on lead.board. ${alarm ? 'Completion wakes you once.' : 'Completion wake off.'} Questions, missing results and the last work stopping wake you automatically.`;
      }
    } else if (squad && bound) {
      watch.reports.check(owner);
    }
  };
  return { input, assigned, cancel, bind: subscription !== undefined ? bind : undefined };
}

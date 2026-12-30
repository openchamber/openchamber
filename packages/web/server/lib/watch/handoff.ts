import { z } from 'zod';
import { parseNodeKey } from '../nodes/paths.js';
import type { ControlInput } from '../openchamber-control/contracts.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { isRecord, isString } from '../shared/guards.js';
import { parseInput, wakeChoice, type WakeChoice } from './contracts.js';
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
  const squad = action === 'squad.create' || action === 'squad.enqueue';
  const requests: { item: string; choice: WakeChoice }[] = [];
  const choice = (parsed: ReturnType<typeof wakeChoice.safeParse>) => {
    if (!lead || !owner) throw new OpenChamberControlError('wakeOnDone needs a lead.', 400);
    if (!watch) throw new OpenChamberControlError('Team alarms are unavailable.', 503);
    return parseInput(parsed);
  };
  if (input.wakeOnDone !== undefined && !session) throw new OpenChamberControlError('Use wakeOnDone on a session assignment or inside each squad task.', 400);
  const requested = input.wakeOnDone !== undefined ? input.wakeOnDone : lead && input.answerNow === true && action === 'session.send' ? true : undefined;
  const alarm = requested === undefined ? undefined : choice(wakeChoice.safeParse(requested));
  if (alarm) {
    if (input.wait === true || input.returnResult === false) throw new OpenChamberControlError('wakeOnDone needs background result delivery.', 400);
    input = { ...input, returnResult: true };
    delete input.wakeOnDone;
  }
  if (squad && isRecord(input.squad)) {
    const tasks = taskList.safeParse(input.squad.tasks).data?.map(task => {
      if (!isRecord(task) || task.wakeOnDone === undefined) return task;
      const { wakeOnDone, ...rest } = task;
      requests.push({ item: String(task.key), choice: choice(wakeChoice.safeParse(wakeOnDone)) });
      return rest;
    });
    if (requests.length) input = { ...input, squad: { ...input.squad, tasks } };
  }
  if (owner && (alarm?.group || requests.some(r => r.choice.group))) {
    watch?.validateGroup(owner, alarm ? [alarm] : requests.map(r => r.choice));
  }
  const cursor = alarm && owner ? watch?.cursor(owner) : undefined;
  let bound = false;
  let rollback: (() => void) | undefined;
  const bind = (id: string, after?: number) => {
    if (!owner || !watch || bound) return;
    const assignments = alarm ? [{ item: id, choice: alarm }] : requests.map(r => ({ ...r, item: `${id}/${r.item}` }));
    if (!assignments.length) return;
    if (assignments.some(a => a.choice.group)) watch.validateGroup(owner, assignments.map(a => a.choice));
    rollback = after === undefined ? watch.started(owner, assignments) : watch.started(owner, assignments, after);
    bound = true;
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
      if (alarm) bind(item, cursor);
      else watch.started(owner);
      if (isRecord(result.resultDelivery)) {
        result.resultDelivery.note = 'Read reports on lead.board. Questions, missing results and the last work stopping wake you automatically.';
      }
    } else if (squad && requests.length && isString(result.squadId)) {
      bind(result.squadId);
      watch.reports.check(owner);
    }
  };
  return { input, assigned, cancel, bind: alarm || requests.length ? bind : undefined };
}

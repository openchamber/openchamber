import { z } from 'zod';
import { parseNodeKey } from '../nodes/paths.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { isRecord, isString } from '../shared/guards.js';
import { parseInput, storedChoice, wakeChoice, type WakeChoice } from './contracts.js';
import type { prepareWake as Prepare } from '../../../contracts/lib/watch/handoff.js';

const receipt = z.object({
  sessionId: z.string(), directory: z.string().optional(), promptDispatched: z.literal(true),
  resultDelivery: z.object({ status: z.string() }).optional(),
});
const tasks = z.array(z.unknown());
export const prepareWake: typeof Prepare = (action, input, owner, lead, watch) => {
  const session = ['session.create', 'session.send', 'session.fork'].includes(action);
  const squad = ['squad.create', 'squad.enqueue', 'squad.resume'].includes(action);
  if (action === 'lead.wake') return { input, assigned() {}, cancel() {}, bind: undefined };
  if (input.wakeOnDone !== undefined && !session && !squad) {
    throw new OpenChamberControlError('Use wakeOnDone on a session or squad assignment.', 400);
  }
  const background = session && input.wait !== true && input.returnResult !== false && isString(input.prompt) && !!input.prompt.trim()
    && (action !== 'session.create' || input.ownWork === true || input.returnResult === true)
    && (action !== 'session.send' || input.sessionId !== owner);
  const automatic = lead && watch && (squad || background) ? true : undefined;
  const requested = input.wakeOnDone === undefined ? automatic : input.wakeOnDone;
  const muted = background && input.wakeOnDone === false;
  let selected: WakeChoice | undefined;
  if (requested !== undefined) {
    if (!lead || !owner) throw new OpenChamberControlError('wakeOnDone needs a lead.', 400);
    if (!watch) throw new OpenChamberControlError('Team alarms are unavailable.', 503);
    if (requested !== false) selected = parseInput((session ? storedChoice : wakeChoice).safeParse(requested));
  }
  const alarm = session ? selected : undefined;
  const subscription: WakeChoice | false | undefined = muted ? false : selected;
  if (input.wakeOnDone !== undefined) {
    input = { ...input };
    delete input.wakeOnDone;
  }
  if (alarm || muted) {
    if (input.wait === true || input.returnResult === false) throw new OpenChamberControlError('wakeOnDone needs background result delivery.', 400);
    input = { ...input, returnResult: true };
  }
  if (squad && isRecord(input.squad)) {
    const mapped = tasks.safeParse(input.squad.tasks).data?.map(row => {
      if (!isRecord(row)) return row;
      const { wakeOnDone: _ignored, ...rest } = row;
      return rest;
    });
    if (mapped) input = { ...input, squad: { ...input.squad, tasks: mapped } };
  }
  if (owner && selected?.group) watch?.validateGroup(owner, [selected]);
  const cursor = session && subscription !== undefined && owner ? watch?.cursor(owner) : undefined;
  let bound = false;
  let rollback: (() => void) | undefined;
  function bind(id: string, after?: number) {
    if (bound || !owner || !watch || subscription === undefined) return;
    bound = true;
    if (selected?.group) watch.validateGroup(owner, [selected]);
    const assignments = [{ item: id, choice: subscription }];
    rollback = after === undefined ? watch.started(owner, assignments) : watch.started(owner, assignments, after);
  }
  const cancel = () => rollback?.();
  return {
    input, bind: subscription === undefined ? undefined : bind, cancel,
    assigned(result) {
      if (!lead || !watch || !owner) return;
      if (session) {
        const sent = receipt.safeParse(result).data;
        if (!sent || sent.resultDelivery?.status === 'not-scheduled') return cancel();
        if (!alarm && !sent.resultDelivery) return;
        const remote = sent.directory ? parseNodeKey(sent.directory) : null;
        if (subscription !== undefined) bind(remote ? `${remote.nodeId}:${sent.sessionId}` : sent.sessionId, cursor);
        else watch.started(owner);
        if (isRecord(result.resultDelivery)) {
          result.resultDelivery.note = `Read reports on lead.board. ${alarm ? 'Completion wakes you once.' : 'Completion wake off.'} Questions, missing results and the last work stopping wake you automatically.`;
        }
      } else if (squad && bound) {
        watch.reports.check(owner);
      }
    },
  };
};

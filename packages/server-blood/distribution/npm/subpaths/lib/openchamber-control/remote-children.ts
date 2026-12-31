import { z } from 'zod';
import { binding } from '../../native.js';
import { sentPromptOf, type SentPrompt } from '../dispatch-results/asked.js';
import { commandPositionSchema } from '../openchamber-sessions/command-position.js';
import { childOwnerOf, type ChildOwner, type RemoteOwner } from '../session-lineage.js';
import { OpenChamberControlError, controlErrorFields } from './error.js';
import type { HubCaller } from '../node-self/routes.js';
import type { ControlInput } from './contracts.js';
import type * as API from '../../../contracts/lib/openchamber-control/remote-children.js';
export type * from '../../../contracts/lib/openchamber-control/remote-children.js';

const marker = binding<() => typeof API.NOT_REMOTE>('control.notRemote');
export const NOT_REMOTE: typeof API.NOT_REMOTE = marker();
const sessionId = z.string().min(1);
const flag = z.boolean().optional();
const request = z.object({
  sessionId: z.string().regex(/^[A-Za-z0-9_-]{4,128}$/), ownWork: flag, returnResult: flag, chosenByAuto: z.literal(true).optional(),
  authority: z.string().optional(), teamRules: z.string().optional(), rulesOnly: z.literal(true).optional(),
});
const receipt = z.object({ assignmentId: z.string().optional(), commandPosition: commandPositionSchema.optional() });
const baselineId = z.string().nullable();
type Request = z.infer<typeof request>;
type Dependencies = Parameters<typeof API.createRemoteChildren>[0];
type Entry = Parameters<Dependencies['register']>[0];
type Run = Parameters<ReturnType<typeof API.createRemoteChildren>['run']>[3];
type Remote = Extract<ChildOwner, { kind: 'remote' }>;
const step = binding<(error: typeof OpenChamberControlError, action: string, input: ControlInput, caller: HubCaller | undefined) =>
  'local' | 'manage' | 'create' | 'send' | 'archive'>('control.remoteStep');
const owns = binding<{ (owner: ChildOwner | null, caller: HubCaller): owner is Remote;
  (owner: ChildOwner | null, caller: HubCaller, request: Request | undefined): owner is Remote }>('control.remoteOwns');
const placement = binding<(request: Request | undefined, caller: HubCaller) => RemoteOwner | undefined>('control.remotePlacement');
const entryOf = binding<(owner: { sessionId: string; chosenByAuto?: true | undefined }, id: string, at: number, caller: HubCaller,
  follow: boolean, after?: string | null, prompt?: SentPrompt) => Entry>('control.remoteEntry');
const refuse = (message: string, code: number) => new OpenChamberControlError(message, code);
const named = (input: ControlInput) => {
  const id = sessionId.safeParse(input.sessionId).data;
  if (!id) throw refuse('sessionId is required', 400);
  return id;
};
const dispatched = (answer: Awaited<ReturnType<Run>>) => 'promptDispatched' in answer && answer.promptDispatched === true;

export const createRemoteChildren: typeof API.createRemoteChildren = ({
  syncTeam, trackStart, reserveSlot, register, defer, registered, noteParentMessage, unregister, readSession, archive, interrupt, now = Date.now,
}) => {
  async function reserve() {
    if (trackStart) return trackStart();
    if (!reserveSlot) throw refuse('Machine placements are not kept on this server', 503);
    return reserveSlot().catch((error: Error) => {
      const fields = controlErrorFields(error);
      throw new OpenChamberControlError(error.message, Number(fields?.statusCode) || 503, { code: fields?.code ?? 'no_free_slot' });
    });
  }
  async function create(input: ControlInput, caller: HubCaller, run: Run) {
    if (!flag.safeParse(input.requireSlot).success) throw refuse('requireSlot must be a boolean', 400);
    const parsed = input.remoteOwner === undefined ? undefined : request.safeParse(input.remoteOwner);
    if (parsed && !parsed.success) throw refuse('remoteOwner names the hub session that owns the new one: { sessionId }', 400);
    const asked = parsed?.data;
    const owner = placement(asked, caller);
    const start = input.requireSlot === true ? await reserve() : null;
    let entry: { id: string } | undefined;
    async function unwind() {
      start?.release();
      if (entry) await unregister(entry.id).catch((error: Error) => console.warn('[node-self] could not unwind a failed launch:', error));
    }
    try {
      const answer = await run({
        remoteHubLabel: caller.hubLabel,
        async beforePrompt(id) {
          start?.bind(id);
          if (owner && asked?.teamRules) await syncTeam?.(id, '', { owner: owner.sessionId, hub: caller.hub, rules: asked.teamRules });
          if (asked && asked.returnResult !== false) entry = await register(entryOf(asked, id, now(), caller, owner !== undefined, null));
        },
        ...(owner && { remoteOwner: owner }), ...(owner && asked?.authority && { authority: asked.authority }),
      });
      if (!dispatched(answer)) await unwind();
      return answer;
    } catch (error) {
      await unwind();
      throw error;
    }
  }
  async function send(input: ControlInput, caller: HubCaller, run: Run) {
    const id = sessionId.safeParse(input.sessionId).data;
    const asked = request.safeParse(input.remoteOwner).data;
    if (!id || !asked) throw refuse('Name the session and the hub session that owns it', 400);
    const session = await readSession(id);
    const owner = childOwnerOf(session);
    if (!owns(owner, caller, asked)) {
      if (asked.returnResult === false) return run(null);
      throw refuse(`${id} is not owned by that session on this hub`, 403);
    }
    if (asked.teamRules !== undefined) {
      await syncTeam?.(id, '', { owner: owner.sessionId, hub: caller.hub, rules: asked.teamRules });
      if (asked.rulesOnly) return run(null);
    }
    const resumes = Boolean(session.time?.archived) && input.returnResult !== false && input.wait !== true;
    const at = now();
    const answer = await run(null);
    if (!dispatched(answer)) return answer;
    const prompt = sentPromptOf(receipt.parse(answer), input.answerNow === true);
    if (asked.returnResult === false && !resumes) {
      if (prompt) {
        await noteParentMessage({ parentSessionId: owner.sessionId, sessionId: id, dispatchedAt: at, remoteOwner: caller, prompt })
          .catch((error: Error) => console.warn('[node-self] could not note a message from the hub:', error));
      }
      return { ...answer, remoteOwnerConfirmed: true };
    }
    const after = 'baselineIdleRecordId' in answer ? baselineId.safeParse(answer.baselineIdleRecordId).data : undefined;
    const entry = entryOf(owner, id, at, caller, true, after, prompt);
    try {
      try { await register(entry); }
      catch {
        try { await register(entry); }
        catch (error) {
          await defer?.(entry);
          throw error;
        }
      }
      return { ...answer, remoteResultScheduled: true };
    } catch (error) {
      console.warn('[node-self] could not schedule the result of an admitted prompt:', error);
      return { ...answer, remoteResultScheduled: false };
    }
  }
  async function manage(action: string, input: ControlInput, caller: HubCaller) {
    const id = named(input);
    const owner = childOwnerOf(await readSession(id));
    if (!owns(owner, caller, request.safeParse(input.remoteOwner).data)) throw refuse('Only the owner can manage this session', 403);
    if (action === 'session.status') return { registered: registered?.(caller.hub, owner.sessionId, id) ?? false };
    if (!interrupt) throw refuse('Stopping a session is not available on this server', 503);
    return { sessionId: id, stopped: await interrupt(id) };
  }
  async function archiveOwned(input: ControlInput, caller: HubCaller) {
    const id = named(input);
    if (!owns(childOwnerOf(await readSession(id)), caller)) throw refuse(`${id} was not started by this hub; only those can be archived from there`, 403);
    if ((await archive(id)).failedIds.length) throw refuse(`Could not archive ${id}`, 502);
    return { sessionId: id, archived: true };
  }
  return {
    async run(action, input, caller, run) {
      const next = step(OpenChamberControlError, action, input, caller);
      if (!caller || next === 'local') return NOT_REMOTE;
      if (next === 'manage') return manage(action, input, caller);
      if (next === 'create') return create(input, caller, run);
      return next === 'send' ? send(input, caller, run) : archiveOwned(input, caller);
    },
  };
};

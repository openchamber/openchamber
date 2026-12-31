import { binding } from '../../native.js';
import { rejectAutomaticTarget } from '../nodes/agent-target.js';
import { readLead } from '../session-lead/metadata.js';
import { childOwnerOf } from '../session-lineage.js';
import { asNonEmptyString, isRecord } from '../shared/guards.js';
import { prepareWake } from '../watch/handoff.js';
import { withAssignment } from './assignment.js';
import { OpenChamberControlError } from './error.js';
import { prepareHandoff } from './handoff.js';
import { createRemoteChildren } from './remote-children.js';
import type { ControlInput, ControlOptions } from './contracts.js';
import type * as API from '../../../contracts/lib/openchamber-control/assignment-routing.js';

const unavailable = (message: string) => Promise.reject(new OpenChamberControlError(message, 503));
const schedules = binding<(action: string, input: ControlInput, options: ControlOptions) => boolean>('control.routeSchedule');
const prompts = binding<(input: ControlInput, options: ControlOptions) => boolean>('control.routePrompt');
const returning = binding<(input: ControlInput, owned: boolean, lead: boolean, watched: boolean, sent: boolean) => ControlInput>('control.routeReturn');
const needsRules = binding<(action: string, input: ControlInput) => boolean>('control.routeRules');

export const remoteAssignments: typeof API.remoteAssignments = (dependencies, readSession, archive, ...[interrupt]) => {
  const { machineWork, dispatchResults: results, syncTeam, now = Date.now } = dependencies;
  return createRemoteChildren({
    syncTeam, readSession, archive, interrupt, now,
    ...(machineWork?.trackStart
      ? { trackStart: () => machineWork.trackStart?.() ?? unavailable('Machine placements are not kept on this server') }
      : { reserveSlot: () => machineWork?.reserveSlot?.() ?? unavailable('Agent slots are not kept on this server') }),
    register: entry => results?.register(entry) ?? unavailable('Returning a session result is not available on this server'),
    defer: async entry => results?.deferRegistration?.(entry),
    registered: (hub, parent, id) => results?.registeredForHub?.(hub, parent, id) ?? false,
    noteParentMessage: async message => results?.noteParentMessage(message),
    unregister: async id => results?.unregister(id),
  });
};

export const routeAssignments: typeof API.routeAssignments = (dependencies, worker, executeHere, ...[readSession]) => {
  const { machineWork, dispatchResults: results, leadActions = null, watchRuntime, now = Date.now } = dependencies;
  async function ownsRecipient(owner: string, recipient: string) {
    const remote = await machineWork?.ownerOf?.(recipient);
    if (remote !== undefined) return remote === owner;
    const local = readSession ? childOwnerOf(await readSession(recipient)) : null;
    return local?.kind === 'local' && local.sessionId === owner;
  }
  return async (action, input = {}, contextDirectory, options = {}) => {
    const session = await worker.assertAllowed(action, options);
    rejectAutomaticTarget(input.target);
    const { hubCaller, contextSessionId: owner } = options;
    const lead = !hubCaller && Boolean(session?.metadata && readLead(session.metadata, session.parentID));
    if (!hubCaller && (action === 'session.create' || action.startsWith('squad.'))) input = prepareHandoff(action, input, lead);
    if (schedules(action, input, options) && (lead || childOwnerOf({ metadata: session?.metadata })
      || results?.pending().some(entry => entry.follow && entry.parentSessionId === owner && !entry.remoteOwner))) {
      input = { ...input, targetSessionId: owner };
    }
    if (owner && prompts(input, options)) {
      const recipient = asNonEmptyString(input.sessionId);
      const sent = action === 'session.send' && recipient !== null && recipient !== owner && Boolean(results);
      const owned = sent ? await ownsRecipient(owner, recipient) : action === 'session.create' && input.ownWork === true;
      input = returning(input, owned, lead, Boolean(watchRuntime), sent);
    }
    if (!hubCaller && machineWork && needsRules(action, input)) {
      const id = asNonEmptyString(owner);
      const rules = lead && id ? await dependencies.readTeamRules?.(id).catch(() => undefined) : undefined;
      input = { ...input, teamRules: rules === undefined ? undefined : rules?.trim() ?? '' };
    }
    const wake = prepareWake(action, input, owner, lead, watchRuntime);
    input = wake.input;
    if (wake.bind) options = { ...options, bindWake: wake.bind };
    const here = (next = input, chosenByAuto?: true) => {
      const id = asNonEmptyString(next.sessionId);
      if (action === 'session.send' && id) wake.bind?.(id);
      return executeHere(action, next, contextDirectory, options, chosenByAuto);
    };
    try {
      const result = await withAssignment(action, options, leadActions, now, async () =>
        machineWork && !hubCaller ? machineWork.route(action, input, contextDirectory, options, here) : here());
      if (isRecord(result)) wake.assigned(result);
      else wake.cancel();
      return result;
    } catch (error) {
      wake.cancel();
      throw error;
    }
  };
};

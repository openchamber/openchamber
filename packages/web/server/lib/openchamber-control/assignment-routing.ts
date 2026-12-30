import { readLead } from '../session-lead/metadata.js';
import { asNonEmptyString, isRecord } from '../shared/guards.js';
import { prepareWake } from '../watch/handoff.js';
import { withAssignment } from './assignment.js';
import type { ControlInput, ControlOptions } from './contracts.js';
import { OpenChamberControlError } from './error.js';
import { prepareHandoff } from './handoff.js';
import { createRemoteChildren } from './remote-children.js';
import type { ControlDependencies } from './service.js';
import type { createWorkerGate } from './squad-worker.js';

type RemoteOptions = Parameters<typeof createRemoteChildren>[0];

export function remoteAssignments(dependencies: ControlDependencies, readSession: RemoteOptions['readSession'], archive: RemoteOptions['archive']) {
  const { machineWork, dispatchResults, now = Date.now } = dependencies;
  return createRemoteChildren({
    syncTeam: dependencies.syncTeam,
    reserveSlot: () => (machineWork ? machineWork.reserveSlot() : Promise.reject(new OpenChamberControlError('Agent slots are not kept on this server', 503))),
    register: (entry) => (dispatchResults ? dispatchResults.register(entry) : Promise.reject(new OpenChamberControlError('Returning a session result is not available on this server', 503))),
    noteParentMessage: (message) => dispatchResults?.noteParentMessage(message) ?? Promise.resolve(),
    unregister: (id) => dispatchResults?.unregister(id) ?? Promise.resolve(),
    readSession, archive,
    now,
  });
}

type ExecuteHere<Answer> = (action: string, input: ControlInput, directory: ControlInput['directory'], options: ControlOptions, chosenByAuto?: true) => Promise<Answer>;

export function routeAssignments<Answer>(dependencies: ControlDependencies, worker: ReturnType<typeof createWorkerGate>, executeHere: ExecuteHere<Answer>) {
  const { machineWork, leadActions = null, watchRuntime, now = Date.now } = dependencies;
  return async (action: string, input: ControlInput = {}, contextDirectory?: ControlInput['directory'], options: ControlOptions = {}) => {
    const caller = await worker.assertAllowed(action, options);
    const lead = !options.hubCaller && Boolean(caller && readLead(caller));
    if (!options.hubCaller && (action === 'session.create' || action.startsWith('squad.'))) {
      input = prepareHandoff(action, input, lead);
    }
    if (!options.hubCaller && machineWork && (action === 'session.send' || (action === 'session.create' && input.ownWork === true && input.target))) {
      const owner = asNonEmptyString(options.contextSessionId);
      const rules = lead && owner ? await dependencies.readTeamRules?.(owner).catch(() => undefined) : undefined;
      input = { ...input, teamRules: rules === undefined ? undefined : rules?.trim() ?? '' };
    }
    const handoff = prepareWake(action, input, options.contextSessionId, lead, watchRuntime);
    input = handoff.input;
    if (handoff.bind) options = { ...options, bindWake: handoff.bind };
    const local = (next = input, chosenByAuto?: true) => {
      const id = asNonEmptyString(next.sessionId);
      if (action === 'session.send' && id) handoff.bind?.(id);
      return executeHere(action, next, contextDirectory, options, chosenByAuto);
    };
    try {
      const result = await withAssignment(action, options, leadActions, now, async () => machineWork && !options.hubCaller
        ? machineWork.route(action, input, contextDirectory, options, local)
        : local());
      if (isRecord(result)) handoff.assigned(result);
      else handoff.cancel();
      return result;
    } catch (error) {
      handoff.cancel();
      throw error;
    }
  };
}

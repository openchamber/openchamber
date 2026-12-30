import { z } from 'zod';

import { childOwnerOf } from '../session-lineage.js';
import type { RemoteOwner } from '../session-lineage.js';
import { commandPositionSchema } from '../openchamber-sessions/command-position.js';
import type { ParentMessage } from '../dispatch-results/runtime.js';
import type { HubCaller } from '../node-self/routes.js';
import type { SlotReservation } from '../node-self/slots.js';
import { sentPromptOf, type SentPrompt } from '../dispatch-results/asked.js';
import { OpenChamberControlError, controlErrorFields } from './error.js';
import type { ControlInput } from './contracts.js';
import type { ControlOptions } from './service.js';

export const NOT_REMOTE = Symbol('not-remote');

const ownerInputSchema = z.object({
  sessionId: z.string().regex(/^[A-Za-z0-9_-]{4,128}$/), ownWork: z.boolean().optional(), returnResult: z.boolean().optional(),
  chosenByAuto: z.literal(true).optional(), authority: z.string().optional(), teamRules: z.string().optional(), rulesOnly: z.literal(true).optional(),
});

const sentReceiptSchema = z.object({ assignmentId: z.string().optional(), commandPosition: commandPositionSchema.optional() });

export interface RemoteCreateOptions {
  authority?: string;
  remoteOwner?: RemoteOwner;
  remoteHubLabel: string;
  beforePrompt: (sessionId: string) => Promise<void>;
}

export type MachineAnswer = object;

export interface MachineWork {
  ownerOf?: (sessionId: string) => Promise<string | null | undefined>;
  route: <Answer>(action: string, input: ControlInput, contextDirectory: ControlInput['directory'], options: ControlOptions, here: (input?: ControlInput, chosenByAuto?: true) => Promise<Answer>) => Promise<Answer | MachineAnswer>;
  reserveSlot: () => Promise<SlotReservation>;
}

interface RemoteChildrenDependencies {
  registered: (hub: string, parent: string, sessionId: string) => boolean;
  defer: (entry: Parameters<RemoteChildrenDependencies['register']>[0]) => Promise<void>;
  syncTeam?: ReturnType<typeof import('../session-knowledge/runtime.js').createSessionKnowledgeRuntime>['syncTeam'] | undefined;
  reserveSlot: () => Promise<SlotReservation>;
  register: (entry: { parentSessionId: string; sessionId: string; dispatchedAt: number; afterIdleId?: string | null; remoteOwner: { hub: string; hubLabel: string }; follow: boolean; chosenByAuto?: true; prompt?: SentPrompt }) => Promise<{ id: string }>;
  noteParentMessage: (message: ParentMessage) => Promise<void>;
  unregister: (id: string) => Promise<void>;
  readSession: (sessionId: string) => Promise<{ metadata?: unknown; time?: { archived?: number | null } }>;
  archive: (sessionId: string) => Promise<{ failedIds: string[] }>;
  interrupt: (sessionId: string) => Promise<boolean>;
  now?: () => number;
}

export const createRemoteChildren = ({ syncTeam, reserveSlot, register, defer, registered, noteParentMessage, unregister, readSession, archive, interrupt, now = Date.now }: RemoteChildrenDependencies) => {
  const archiveForHub = async (input: ControlInput, caller: HubCaller) => {
    const sessionId = z.string().min(1).safeParse(input.sessionId).data;
    if (!sessionId) throw new OpenChamberControlError('sessionId is required', 400);
    const owner = childOwnerOf(await readSession(sessionId));
    if (owner?.kind !== 'remote' || owner.hub !== caller.hub) {
      throw new OpenChamberControlError(`${sessionId} was not started by this hub; only those can be archived from there`, 403);
    }
    const { failedIds } = await archive(sessionId);
    if (failedIds.length > 0) throw new OpenChamberControlError(`Could not archive ${sessionId}`, 502);
    return { sessionId, archived: true };
  };

  type RunAction = (options: RemoteCreateOptions | null) => Promise<object>;

  const createForHub = async (input: ControlInput, caller: HubCaller, runCreate: RunAction) => {
    if (!z.boolean().optional().safeParse(input.requireSlot).success) throw new OpenChamberControlError('requireSlot must be a boolean', 400);
    const owned = input.remoteOwner === undefined ? null : ownerInputSchema.safeParse(input.remoteOwner);
    if (owned && !owned.success) throw new OpenChamberControlError('remoteOwner names the hub session that owns the new one: { sessionId }', 400);
    const request = owned?.data;
    const auto = request?.chosenByAuto ? { chosenByAuto: true as const } : {};
    const remoteOwner = request && request.ownWork !== false ? { ...caller, sessionId: request.sessionId, ...auto } : undefined;
    const returnResult = request !== undefined && request.returnResult !== false;
    const reservation = input.requireSlot === true ? await reserveSlot().catch((error: Error) => {
      const fields = controlErrorFields(error);
      throw new OpenChamberControlError(error.message, Number(fields?.statusCode) || 503, { code: fields?.code ?? 'no_free_slot' });
    }) : null;
    let registration: { id: string } | undefined;
    const options: RemoteCreateOptions = {
      remoteHubLabel: caller.hubLabel,
      beforePrompt: async (sessionId) => {
        reservation?.bind(sessionId);
        if (remoteOwner && request?.teamRules) {
          await syncTeam?.(sessionId, '', { owner: remoteOwner.sessionId, hub: caller.hub, rules: request.teamRules });
        }
        if (!request || !returnResult) return;
        registration = await register({ parentSessionId: request.sessionId, sessionId, dispatchedAt: now(), afterIdleId: null, remoteOwner: caller, follow: remoteOwner !== undefined, ...auto });
      },
    };
    if (remoteOwner) options.remoteOwner = remoteOwner;
    if (remoteOwner && request?.authority) options.authority = request.authority;
    const unwind = async () => {
      reservation?.release();
      if (registration) await unregister(registration.id).catch((error: Error) => console.warn('[node-self] could not unwind a failed launch:', error));
    };
    const answer = await runCreate(options).catch(async (error: Error) => { await unwind(); throw error; });
    if (!('promptDispatched' in answer) || answer.promptDispatched !== true) await unwind();
    return answer;
  };

  const sendForHub = async (input: ControlInput, caller: HubCaller, runAction: RunAction) => {
    const sessionId = z.string().min(1).safeParse(input.sessionId).data;
    const request = ownerInputSchema.safeParse(input.remoteOwner).data;
    if (!sessionId || !request) throw new OpenChamberControlError('Name the session and the hub session that owns it', 400);
    const session = await readSession(sessionId);
    const owner = childOwnerOf(session);
    const owned = owner?.kind === 'remote' && owner.hub === caller.hub && owner.sessionId === request.sessionId;
    if (!owned && request.returnResult === false) return runAction(null);
    if (!owned) {
      throw new OpenChamberControlError(`${sessionId} is not owned by that session on this hub`, 403);
    }
    if (request.teamRules !== undefined) {
      await syncTeam?.(sessionId, '', { owner: owner.sessionId, hub: caller.hub, rules: request.teamRules });
      if (request.rulesOnly) return runAction(null);
    }
    const resumes = Boolean(session.time?.archived) && input.returnResult !== false && input.wait !== true;
    const dispatchedAt = now();
    const answer = await runAction(null);
    if (!('promptDispatched' in answer) || answer.promptDispatched !== true) return answer;
    const baseline = 'baselineIdleRecordId' in answer ? z.string().nullable().safeParse(answer.baselineIdleRecordId).data : undefined;
    const prompt = sentPromptOf(sentReceiptSchema.parse(answer), input.answerNow === true);
    if (request.returnResult === false && !resumes) {
      if (prompt) await noteParentMessage({ parentSessionId: owner.sessionId, sessionId, dispatchedAt, remoteOwner: caller, prompt }).catch((error: Error) => console.warn('[node-self] could not note a message from the hub:', error));
      return { ...answer, remoteOwnerConfirmed: true };
    }
    const registration: Parameters<typeof register>[0] = { parentSessionId: owner.sessionId, sessionId, dispatchedAt, remoteOwner: caller, follow: true };
    if (owner.chosenByAuto) registration.chosenByAuto = true;
    if (baseline !== undefined) registration.afterIdleId = baseline;
    if (prompt) registration.prompt = prompt;
    try {
      try { await register(registration); } catch {
        await register(registration).catch(async (error: Error) => {
          await defer(registration);
          throw error;
        });
      }
      return { ...answer, remoteResultScheduled: true };
    } catch (error) {
      console.warn('[node-self] could not schedule the result of an admitted prompt:', error);
      return { ...answer, remoteResultScheduled: false };
    }
  };

  const run = async (action: string, input: ControlInput, caller: HubCaller | undefined, runAction: RunAction) => {
    const asksForRemote = input.remoteOwner !== undefined || input.requireSlot !== undefined;
    if (asksForRemote && !caller) throw new OpenChamberControlError('remoteOwner and requireSlot come only from another OpenChamber that added this one as a machine', 403);
    if (!caller) return NOT_REMOTE;
    if (action === 'session.stop' || (action === 'session.status' && input.remoteOwner !== undefined)) {
      const sessionId = z.string().min(1).safeParse(input.sessionId).data;
      if (!sessionId) throw new OpenChamberControlError('sessionId is required', 400);
      const owner = childOwnerOf(await readSession(sessionId));
      const request = ownerInputSchema.safeParse(input.remoteOwner).data;
      if (owner?.kind !== 'remote' || owner.hub !== caller.hub || owner.sessionId !== request?.sessionId) {
        throw new OpenChamberControlError('Only the owner can manage this session', 403);
      }
      if (action === 'session.status') return { registered: registered(caller.hub, owner.sessionId, sessionId) };
      return { sessionId, stopped: await interrupt(sessionId) };
    }
    if (action === 'session.create') return createForHub(input, caller, runAction);
    if (asksForRemote) {
      if (action === 'session.send' && input.remoteOwner !== undefined && input.requireSlot === undefined) return sendForHub(input, caller, runAction);
      throw new OpenChamberControlError('requireSlot applies to session.create; remoteOwner applies to session.create and session.send', 400);
    }
    if (action === 'session.archive') return archiveForHub(input, caller);
    return NOT_REMOTE;
  };

  return { run };
};

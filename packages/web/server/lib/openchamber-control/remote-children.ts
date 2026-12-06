import { z } from 'zod';

import { childOwnerOf } from '../session-lineage.js';
import type { RemoteOwner } from '../session-lineage.js';
import type { HubCaller } from '../node-self/routes.js';
import type { SlotReservation } from '../node-self/slots.js';
import { OpenChamberControlError, controlErrorFields } from './error.js';
import type { ControlInput } from './contracts.js';
import type { ControlOptions } from './service.js';

export const NOT_REMOTE = Symbol('not-remote');

const ownerInputSchema = z.object({ sessionId: z.string().regex(/^[A-Za-z0-9_-]{4,128}$/), ownWork: z.boolean().optional(), returnResult: z.boolean().optional() });

export interface RemoteCreateOptions {
  remoteOwner?: RemoteOwner;
  beforePrompt: (sessionId: string) => Promise<void>;
}

export type MachineAnswer = object;

export interface MachineWork {
  route: <Answer>(action: string, input: ControlInput, contextDirectory: ControlInput['directory'], options: ControlOptions, here: (input?: ControlInput) => Promise<Answer>) => Promise<Answer | MachineAnswer>;
  reserveSlot: () => Promise<SlotReservation>;
  prepareDirectory: (directory: string) => Promise<void>;
}

interface RemoteChildrenDependencies {
  reserveSlot: () => Promise<SlotReservation>;
  prepareDirectory?: (directory: string) => Promise<void>;
  register: (entry: { parentSessionId: string; sessionId: string; dispatchedAt: number; afterIdleId?: string | null; remoteOwner: { hub: string; hubLabel: string }; follow: boolean }) => Promise<{ id: string }>;
  unregister: (id: string) => Promise<void>;
  detach: (id: string, owner: RemoteOwner) => Promise<void>;
  readSession: (sessionId: string) => Promise<{ metadata?: unknown }>;
  archive: (sessionId: string) => Promise<{ failedIds: string[] }>;
  now?: () => number;
}

export const createRemoteChildren = ({ reserveSlot, prepareDirectory = async () => undefined, register, unregister, detach, readSession, archive, now = Date.now }: RemoteChildrenDependencies) => {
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
    const remoteOwner = request && request.ownWork !== false ? { ...caller, sessionId: request.sessionId } : undefined;
    const hasPrompt = z.string().trim().min(1).safeParse(input.prompt).success;
    const returnResult = request !== undefined && request.returnResult !== false;
    if (returnResult && !hasPrompt) throw new OpenChamberControlError('returnResult on another machine requires prompt', 400);
    const directory = z.string().min(1).safeParse(input.directory).data;
    if (remoteOwner && directory) await prepareDirectory(directory);
    const reservation = input.requireSlot === true ? await reserveSlot().catch((error: Error) => {
      const fields = controlErrorFields(error);
      throw new OpenChamberControlError(error.message, Number(fields?.statusCode) || 503, { code: fields?.code ?? 'no_free_slot' });
    }) : null;
    let registration: { id: string } | undefined;
    let createdId: string | undefined;
    const options: RemoteCreateOptions = {
      beforePrompt: async (sessionId) => {
        createdId = sessionId;
        reservation?.bind(sessionId);
        if (!request || !returnResult) return;
        registration = await register({ parentSessionId: request.sessionId, sessionId, dispatchedAt: now(), afterIdleId: null, remoteOwner: caller, follow: remoteOwner !== undefined });
      },
    };
    if (remoteOwner) options.remoteOwner = remoteOwner;
    const unwind = async () => {
      reservation?.release();
      try {
        if (registration) await unregister(registration.id);
        if (createdId && remoteOwner) await detach(createdId, remoteOwner);
        return true;
      } catch (error) {
        console.warn('[node-self] could not unwind a failed launch:', error);
        return false;
      }
    };
    const answer = await runCreate(options).catch(async (error: Error) => { await unwind(); throw error; });
    if (('promptDispatched' in answer && answer.promptDispatched === true)
      || ('promptAdmission' in answer && answer.promptAdmission === 'unknown')) return answer;
    if (!hasPrompt) {
      reservation?.release();
      return answer;
    }
    if (await unwind() || !remoteOwner) return answer;
    return { ...answer, remoteOwnershipRetained: true };
  };

  const sendForHub = async (input: ControlInput, caller: HubCaller, runAction: RunAction) => {
    const sessionId = z.string().min(1).safeParse(input.sessionId).data;
    const request = ownerInputSchema.safeParse(input.remoteOwner).data;
    if (!sessionId || !request) throw new OpenChamberControlError('Name the session and the hub session that owns it', 400);
    const owner = childOwnerOf(await readSession(sessionId));
    if (owner?.kind !== 'remote' || owner.hub !== caller.hub || owner.sessionId !== request.sessionId) {
      throw new OpenChamberControlError(`${sessionId} is not owned by that session on this hub`, 403);
    }
    const dispatchedAt = now();
    const answer = await runAction(null);
    if (!('promptDispatched' in answer) || answer.promptDispatched !== true) return answer;
    const baseline = 'baselineIdleRecordId' in answer ? z.string().nullable().safeParse(answer.baselineIdleRecordId).data : undefined;
    const registration: Parameters<typeof register>[0] = { parentSessionId: owner.sessionId, sessionId, dispatchedAt, remoteOwner: caller, follow: true };
    if (baseline !== undefined) registration.afterIdleId = baseline;
    try {
      await register(registration);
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

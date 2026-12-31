import { sentPromptOf } from '../dispatch-results/asked.js';
import type { Handoff } from '../dispatch-results/provider-recovery.js';
import type { createDispatchResultsRuntime } from '../dispatch-results/runtime.js';
import { asNonEmptyString, isRecord } from '../shared/guards.js';
import type { ControlInput, SessionActionResult } from './contracts.js';
import { OpenChamberControlError } from './error.js';

const RESULT_PENDING_NOTE = 'The session runs in the background. Its answer will be delivered to you automatically as a message when its turn ends, and you will continue from there; a session you run with ownWork keeps sending each later answer the same way until it is archived, or until it sits idle after answering while 200 sessions report back and gives its place to a newer one; then read its later answers with session.messages. Do not poll, sleep, or call session.messages to wait for it; carry on with other work or end your turn.';

interface ResultReturnsDependencies {
  dispatchResults: ReturnType<typeof createDispatchResultsRuntime> | null;
  readSession: (sessionID: string) => Promise<{ metadata?: { openchamber?: unknown } | undefined }>;
}

export const createResultReturns = ({ dispatchResults, readSession }: ResultReturnsDependencies) => {
  function ownedHandoff(session: Awaited<ReturnType<ResultReturnsDependencies['readSession']>> | null | undefined, parent: string, handoff?: Handoff) {
    const placement = session?.metadata?.openchamber;
    if (!handoff || !isRecord(placement) || placement.kind !== 'operator-child' || placement.parentID !== parent) return;
    return { ...handoff, authority: handoff.authority ?? asNonEmptyString(placement.authority) ?? undefined };
  }
  const assertReturnResult = (action: string, input: ControlInput, parentSessionID: string | null) => {
    if (input.wait === true) throw new OpenChamberControlError('returnResult cannot be combined with wait', 400);
    if (!dispatchResults) throw new OpenChamberControlError('Returning a session result is not available on this server', 503);
    if (!parentSessionID) throw new OpenChamberControlError('returnResult needs a calling session to deliver the result to', 400);
    if (!asNonEmptyString(input.prompt)) throw new OpenChamberControlError('returnResult requires prompt', 400);
    if (action === 'session.send' && asNonEmptyString(input.sessionId) === parentSessionID) {
      throw new OpenChamberControlError('returnResult cannot deliver a session\'s result to itself', 400);
    }
    return { dispatchResults, parentSessionID };
  };

  const scheduleResultDelivery = async (result: SessionActionResult, delivery: ReturnType<typeof assertReturnResult>, dispatchedAt: number, chosenByAuto?: true, answerNow = false, handoff?: Handoff) => {
    const { parentSessionID } = delivery;
    const afterIdleId = result.baselineIdleRecordId;
    if (result.promptDispatched !== true) {
      return { status: 'not-scheduled', reason: 'The prompt was not dispatched, so there is no result to return.' };
    }
    try {
      const sent = 'action' in result && result.action === 'send';
      const sentSession = sent ? await readSession(result.sessionId).catch(() => null) : null;
      const placement = sentSession?.metadata?.openchamber;
      const registration: Parameters<typeof delivery.dispatchResults.register>[0] = {
        parentSessionId: parentSessionID,
        sessionId: result.sessionId,
        dispatchedAt,
      };
      if (afterIdleId !== undefined) registration.afterIdleId = afterIdleId;
      const assignment = sent ? ownedHandoff(sentSession, parentSessionID, handoff) : handoff;
      if (assignment) registration.handoff = assignment;
      const prompt = sent ? sentPromptOf(result, answerNow) : undefined;
      if (prompt) registration.prompt = prompt;
      if (chosenByAuto || (isRecord(placement) && placement.chosenByAuto === true)) registration.chosenByAuto = true;
      try {
        await delivery.dispatchResults.register(registration);
      } catch {
        try {
          await delivery.dispatchResults.register(registration);
        } catch (error) {
          await delivery.dispatchResults.deferRegistration?.(registration);
          throw error;
        }
      }
      return { status: 'pending', note: RESULT_PENDING_NOTE };
    } catch (error) {
      return {
        status: 'not-scheduled',
        reason: `The prompt was dispatched. Result delivery could not be registered: ${error instanceof Error ? error.message : String(error)}. Do not resend the prompt.`,
      };
    }
  };

  const noteParentMessage = async (result: SessionActionResult, parentSessionId: string, dispatchedAt: number, answerNow = false, handoff?: Handoff) => {
    const prompt = result.promptDispatched ? sentPromptOf(result, answerNow) : undefined;
    if (!prompt || !dispatchResults) return;
    const session = handoff && await readSession(result.sessionId).catch(() => null);
    const assignment = ownedHandoff(session, parentSessionId, handoff);
    await dispatchResults.noteParentMessage({
      parentSessionId, sessionId: result.sessionId, dispatchedAt, prompt, ...(assignment && { handoff: assignment }),
    }).catch((error: Error) => {
      console.warn(`[OpenChamberControl] could not note a message to ${result.sessionId}; its answer may stay quiet:`, error.message);
    });
  };

  return { assertReturnResult, scheduleResultDelivery, noteParentMessage };
};

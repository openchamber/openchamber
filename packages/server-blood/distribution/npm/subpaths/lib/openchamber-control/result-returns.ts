import { binding } from '../../native.js';
import { sentPromptOf } from '../dispatch-results/asked.js';
import { OpenChamberControlError } from './error.js';
import type { Handoff } from '../dispatch-results/provider-recovery.js';
import type { SentPrompt } from '../dispatch-results/asked.js';
import type { SessionActionResult } from './contracts.js';
import type * as API from '../../../contracts/lib/openchamber-control/result-returns.js';

type Returns = ReturnType<typeof API.createResultReturns>;
type Placement = NonNullable<NonNullable<Awaited<ReturnType<Parameters<typeof API.createResultReturns>[0]['readSession']>>>['metadata']>['openchamber'];
type Results = Parameters<typeof API.createResultReturns>[0]['dispatchResults'];
type Delivery = ReturnType<Returns['assertReturnResult']>;
type Entry = Parameters<Delivery['dispatchResults']['register']>[0];
type Status = Awaited<ReturnType<Returns['scheduleResultDelivery']>>;
const check = binding<(error: typeof OpenChamberControlError, action: string, input: Parameters<Returns['assertReturnResult']>[1],
  results: Results, parent: string | null) => Delivery>('control.returnCheck');
const owned = binding<(placement: Placement, parent: string, handoff: Handoff | undefined) => Handoff | undefined>('control.returnHandoff');
const build = binding<(result: SessionActionResult, parent: string, at: number, placement: Placement, auto: true | undefined,
  handoff: Handoff | undefined, prompt: SentPrompt | undefined) => Entry>('control.returnEntry');
const status = binding<(step: 'pending' | 'unsent' | 'failed', reason?: string) => Status>('control.returnStatus');

export const createResultReturns: typeof API.createResultReturns = ({ dispatchResults, readSession }) => {
  const placementOf = async (id: string) => (await readSession(id).catch(() => null))?.metadata?.openchamber;
  return {
    assertReturnResult: (action, input, parent) => check(OpenChamberControlError, action, input, dispatchResults, parent),
    async scheduleResultDelivery(result, { dispatchResults: results, parentSessionID }, at, auto, answerNow = false, handoff) {
      if (result.promptDispatched !== true) return status('unsent');
      try {
        const sent = 'action' in result && result.action === 'send';
        const placement = sent ? await placementOf(result.sessionId) : undefined;
        const entry = build(result, parentSessionID, at, placement, auto, sent ? owned(placement, parentSessionID, handoff) : handoff,
          sent ? sentPromptOf(result, answerNow) : undefined);
        try { await results.register(entry); }
        catch {
          try { await results.register(entry); }
          catch (error) {
            await results.deferRegistration?.(entry);
            throw error;
          }
        }
        return status('pending');
      } catch (error) {
        return status('failed', error instanceof Error ? error.message : String(error));
      }
    },
    async noteParentMessage(result, parentSessionId, dispatchedAt, answerNow = false, handoff) {
      const prompt = result.promptDispatched ? sentPromptOf(result, answerNow) : undefined;
      if (!prompt || !dispatchResults) return;
      const { sessionId } = result;
      const assignment = handoff && owned(await placementOf(sessionId), parentSessionId, handoff);
      await dispatchResults.noteParentMessage({
        parentSessionId, sessionId, dispatchedAt, prompt, ...(assignment && { handoff: assignment }),
      }).catch((error: Error) => {
        console.warn(`[OpenChamberControl] could not note a message to ${sessionId}; its answer may stay quiet:`, error.message);
      });
    },
  };
};

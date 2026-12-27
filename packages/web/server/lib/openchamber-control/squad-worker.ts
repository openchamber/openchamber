import type { createPoolServer } from '../pools/server.js';
import { workerActions, workerLink } from '../pools/worker-policy.js';
import { isActionDenied } from '../opencode/permission-rules.js';
import { asNonEmptyString } from '../shared/guards.js';
import type { ControlInput, ControlOptions } from './contracts.js';
import { OpenChamberControlError } from './error.js';
import { ACTIONS_BY_TOOL } from './actions.js';

export type SquadControl = Pick<ReturnType<typeof createPoolServer>, 'executeAction' | 'readCaller'>
  & { [Key in 'areaMaps' | 'mailbox']?: ReturnType<typeof createPoolServer>[Key] };

const workTools = ['openchamber_web', 'openchamber_memory', 'openchamber_knowledge', 'openchamber_image',
  'openchamber_usage', 'openchamber_terminal', 'openchamber_actions'];

export function createWorkerGate(squads?: SquadControl) {
  const assertAllowed = async (action: string, options: ControlOptions) => {
    const sessionId = asNonEmptyString(options.contextSessionId);
    if (!squads || !sessionId || options.hubCaller || workerActions.includes(action)) return;
    if (action === 'report.send' && options.contextPoolFence) return;
    const session = await squads.readCaller(sessionId);
    if (workerLink(session.metadata)) {
      const tool = workTools.find(name => ACTIONS_BY_TOOL[name]?.includes(action));
      if (tool && action !== 'knowledge.show' && !isActionDenied(session.permissions ?? [], tool)) return;
      throw new OpenChamberControlError('Squad workers cannot use this action. Send questions to the owner with openchamber_report.', 403);
    }
  };
  const report = async (input: ControlInput, options: ControlOptions) => {
    const { contextSessionId: sessionId, contextMessageId, contextCallId, contextPoolFence } = options;
    if (!squads || !sessionId || options.hubCaller) throw new OpenChamberControlError('Squad reporting is unavailable', 403);
    const { parentID, metadata } = await squads.readCaller(sessionId);
    const link = workerLink(metadata);
    if (parentID || !link || !contextPoolFence || link.poolFence !== contextPoolFence) {
      throw new OpenChamberControlError('This squad claim is no longer current', 403);
    }
    const squad = Object.fromEntries(Object.entries(input).filter(([key]) => key !== 'action'));
    const poolReportId = contextMessageId && contextCallId ? JSON.stringify([contextMessageId, contextCallId]) : undefined;
    return squads.executeAction('report.send', { squadId: link.poolId, poolFence: contextPoolFence, poolReportId, squad }, sessionId);
  };
  return { assertAllowed, report };
}

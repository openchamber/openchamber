import { binding } from '../../native.js';
import { isActionDenied } from '../opencode/permission-rules.js';
import { workerActions, workerLink } from '../pools/worker-policy.js';
import { asNonEmptyString } from '../shared/guards.js';
import { ACTIONS_BY_TOOL } from './actions.js';
import { OpenChamberControlError } from './error.js';
import type * as API from '../../../contracts/lib/openchamber-control/squad-worker.js';
export type { SquadControl } from '../../../contracts/lib/openchamber-control/squad-worker.js';

type Gate = ReturnType<typeof API.createWorkerGate>;
type Session = Awaited<ReturnType<API.SquadControl['readCaller']>>;
type Link = ReturnType<typeof workerLink>;
type Failure = typeof OpenChamberControlError;
const admit = binding<(error: Failure, action: string, session: Session, link: Link, tools: typeof ACTIONS_BY_TOOL,
  denied: typeof isActionDenied) => Session | undefined>('control.squadGate');
const claim = binding<(error: Failure, input: Parameters<Gate['report']>[0], options: Parameters<Gate['report']>[1], session: Session,
  link: Link) => Parameters<API.SquadControl['executeAction']>[1]>('control.squadReport');

export const createWorkerGate: typeof API.createWorkerGate = squads => ({
  async assertAllowed(action, options) {
    const id = asNonEmptyString(options.contextSessionId);
    if (!squads || !id || options.hubCaller || workerActions.includes(action)) return undefined;
    if (action === 'report.send' && options.contextPoolFence) return undefined;
    const session = await squads.readCaller(id);
    return admit(OpenChamberControlError, action, session, workerLink(session.metadata), ACTIONS_BY_TOOL, isActionDenied);
  },
  async report(input, options) {
    const id = options.contextSessionId;
    if (!squads || !id || options.hubCaller) throw new OpenChamberControlError('Squad reporting is unavailable', 403);
    const session = await squads.readCaller(id);
    return squads.executeAction('report.send', claim(OpenChamberControlError, input, options, session, workerLink(session.metadata)), id);
  },
});

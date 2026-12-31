import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/openchamber-control/waiting-on.js';

type Channel = ReturnType<typeof API.createWaitingOn>;
type Reader = Parameters<typeof API.createWaitingOn>[0]['readPendingRequests'];
const pending = binding<(reader: Reader, session: string) => ReturnType<Channel['waitingOn']>>('control.hold');
const hold = binding<<R extends { promptDispatched: boolean }>(reader: Reader, session: string, running: boolean | 'unknown',
  result: R, agent: boolean) => R>('control.hold');
export const createWaitingOn: typeof API.createWaitingOn = ({ readPendingRequests, isRunning }) => ({
  waitingOn: session => pending(readPendingRequests, session),
  withPromptHold: (session, running, result, agent) => hold(readPendingRequests, session, running, result, agent),
  async runningBeforePrompt(session) {
    try { return await isRunning(session); }
    catch (error) {
      console.warn('[session.send] could not read whether the session runs:', error instanceof Error ? error.message : error);
      return 'unknown';
    }
  },
});

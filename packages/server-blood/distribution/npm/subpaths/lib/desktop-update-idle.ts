import { binding } from '../native.js';
import { isWorkflowQuestionPageId } from './workflows/engine/questions.js';
import type * as API from '../../contracts/lib/desktop-update-idle.js';
export type { DesktopUpdateIdle, SessionStateReader } from '../../contracts/lib/desktop-update-idle.js';

type Reader = API.SessionStateReader;
type Snapshot<Name extends keyof Reader> = ReturnType<Reader[Name]>;
const working = binding<(states: Snapshot<'getSessionStateSnapshot'>, activity: Snapshot<'getSessionActivitySnapshot'>,
  pending: Snapshot<'getPendingBlockingRequestsSnapshot'>, isQuestion: typeof isWorkflowQuestionPageId) => Set<string> | null>('desktopWork.sessions');
export const workingSessionIds: typeof API.workingSessionIds = runtime => {
  const states = runtime.getSessionStateSnapshot();
  return working(states, runtime.getSessionActivitySnapshot(), runtime.getPendingBlockingRequestsSnapshot(), isWorkflowQuestionPageId);
};
export const readSessionActivity: typeof API.readSessionActivity = runtime => {
  const ids = workingSessionIds(runtime);
  return !ids ? 'unknown' : ids.size ? 'busy' : 'idle';
};

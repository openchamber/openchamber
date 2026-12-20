import { createModelSwitchOwnerNotice } from './owner-notice.js';
import { createLimitFailoverRuntime, type LimitFailoverDependencies } from './runtime.js';

interface LimitFailoverOptions extends LimitFailoverDependencies {
  broadcastUiEvent: NonNullable<LimitFailoverDependencies['broadcastUiEvent']>;
  openCodeClient: Parameters<typeof createModelSwitchOwnerNotice>[0];
}

export const createLimitFailover = ({ openCodeClient, broadcastUiEvent, ...options }: LimitFailoverOptions) => {
  const tellOwner = createModelSwitchOwnerNotice(openCodeClient);
  return createLimitFailoverRuntime({
    ...options,
    broadcastUiEvent: (event) => {
      broadcastUiEvent(event);
      void tellOwner(event.properties);
    },
  });
};

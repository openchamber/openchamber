import { createModelSwitchOwnerNotice } from './owner-notice.js';
import { createLimitFailoverRuntime } from './runtime.js';
import type { createLimitFailover as Create } from '../../../contracts/lib/limit-failover/wiring.js';

export const createLimitFailover: typeof Create = ({ openCodeClient, broadcastUiEvent, ...options }) => {
  const announce = createModelSwitchOwnerNotice(openCodeClient);
  return createLimitFailoverRuntime({ ...options, broadcastUiEvent(event) {
    broadcastUiEvent(event);
    void announce(event.properties);
  } });
};

import type { MobileConnectionNotice } from './MobileConnectionWelcome';
import type { AutoConnectOutcome } from './mobileConnections';

export const autoConnectNoticeFor = (outcome: AutoConnectOutcome): MobileConnectionNotice | null => {
  if (outcome.status === 'needs-login') return { kind: 'auth-expired', label: outcome.label };
  if (outcome.status === 'unreachable' || outcome.status === 'relay-limit') return { kind: outcome.status, label: outcome.label };
  return null;
};

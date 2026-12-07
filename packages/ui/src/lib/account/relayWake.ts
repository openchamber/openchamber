import { withDeadline } from '@/lib/timing/withDeadline';

const RELAY_WAKE_WAIT_MS = 3_000;

export type RelayWake = () => Promise<boolean>;

export const relayWakeOnce = (send: () => Promise<boolean>): RelayWake => {
  let sent: Promise<boolean> | null = null;
  return () => {
    sent ??= withDeadline(RELAY_WAKE_WAIT_MS, send(), 'relay wake').catch(() => false);
    return sent;
  };
};

export const accountRelayWake = (instanceId: string | undefined): RelayWake | undefined => {
  if (!instanceId) return undefined;
  return relayWakeOnce(async () => (await import('@/stores/useOpenChamberAccountStore')).accountActions.wake(instanceId));
};

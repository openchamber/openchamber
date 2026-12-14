const RELAY_WAKE_WAIT_MS = 3_000;

export type RelayWake = () => Promise<boolean>;

const withinWait = (sent: Promise<boolean>): Promise<boolean> =>
  new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), RELAY_WAKE_WAIT_MS);
    sent.then(
      (woke) => {
        clearTimeout(timer);
        resolve(woke);
      },
      () => {
        clearTimeout(timer);
        resolve(false);
      },
    );
  });

export const relayWakeOnce = (send: () => Promise<boolean>): RelayWake => {
  let sent: Promise<boolean> | null = null;
  return () => {
    sent ??= withinWait(send());
    return sent;
  };
};

export const accountRelayWake = (_instanceId: string | undefined): RelayWake | undefined => undefined;

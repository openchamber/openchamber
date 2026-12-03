let reported = false;

export const reportStartupContentReady = (): void => {
  if (reported) return;
  reported = true;
  globalThis.window?.__OPENCHAMBER_STARTUP_CONTENT_READY__?.();
};

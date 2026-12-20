let suppressed = false;

export const suppressAutoConnect = (): void => {
  suppressed = true;
};

export const resumeAutoConnect = (): void => {
  suppressed = false;
};

export const isAutoConnectSuppressed = (): boolean => suppressed;

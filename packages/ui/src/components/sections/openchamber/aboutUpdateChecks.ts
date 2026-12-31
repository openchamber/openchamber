type CheckResult = { available: boolean; error: string | null };

export const checksConfirmLatestVersion = (update: CheckResult, remoteHost: CheckResult & { checking: boolean }) =>
  !update.available && !update.error && !remoteHost.checking && !remoteHost.available && !remoteHost.error;

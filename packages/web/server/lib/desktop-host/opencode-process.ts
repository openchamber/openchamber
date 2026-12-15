import type { ManagedOpenCodeProcess } from '../opencode/lifecycle.js';

export const describeDesktopOpenCodeProcess = (managed: boolean, openCode: ManagedOpenCodeProcess | null, port: number | null) => ({
  managed,
  pid: managed ? openCode?.pid ?? null : null,
  port: managed ? port : null,
  startedBefore: managed ? openCode?.readLaunch?.().startedBefore ?? null : null,
});

import { z } from 'zod';

import { canUseElectronDesktopIPC, invokeDesktop, isDesktopLocalOriginActive } from './desktop';

const serverServiceStatusSchema = z.object({
  supported: z.boolean(),
  keepRunning: z.boolean(),
  blockedReason: z.enum(['unsupported', 'appimage', 'policy']).nullable(),
  running: z.boolean(),
  startedAt: z.number().nullable(),
  memoryBytes: z.number().nullable(),
});

export type DesktopServerServiceStatus = z.infer<typeof serverServiceStatusSchema>;

export const isDesktopServerServiceActive = (): boolean => (
  typeof window !== 'undefined' && window.__OPENCHAMBER_SERVER_SERVICE__ === true && isDesktopLocalOriginActive()
);

const available = () => canUseElectronDesktopIPC() && isDesktopServerServiceActive();

export const getDesktopServerServiceStatus = async (): Promise<DesktopServerServiceStatus | null> => {
  if (!available()) return null;
  const parsed = serverServiceStatusSchema.safeParse(await invokeDesktop('desktop_server_service_status').catch(() => null));
  return parsed.success ? parsed.data : null;
};

export const setDesktopKeepServerRunning = async (enabled: boolean): Promise<boolean> => {
  if (!available()) return false;
  return (await invokeDesktop('desktop_server_set_keep_running', { enabled }).catch(() => null)) !== null;
};

export const restartDesktopServer = async (): Promise<boolean> => {
  if (!available()) return false;
  return (await invokeDesktop<boolean>('desktop_server_restart').catch(() => null)) === true;
};

export const quitAndStopDesktopServer = async (): Promise<void> => {
  if (available()) await invokeDesktop('desktop_server_quit_and_stop').catch(() => null);
};

import { canUseElectronDesktopIPC, invokeDesktop } from '@/lib/desktop';
import { getElectronPlatform } from '@/lib/desktopRuntime';

export const isMacElectronDesktop = (): boolean => getElectronPlatform() === 'darwin' && canUseElectronDesktopIPC();

export const clearDesktopSessionNotifications = (sessionId: string): void => {
  if (!isMacElectronDesktop()) return;
  void invokeDesktop('desktop_clear_session_notifications', { sessionId }).catch(() => {});
};

import { z } from 'zod';

import { getDesktopBridge, hasDesktopInvoke, invokeDesktop } from '@/lib/desktop';
import { transferSchema, type DesktopTransfer } from './desktop-update-info';

export const listenDesktopTransfer = async (handler: (transfer: DesktopTransfer) => void) => {
  const bridge = getDesktopBridge();
  if (!bridge?.listen) return () => {};
  const unlisten = await bridge.listen('openchamber:update-transfer', (event) => {
    const parsed = transferSchema.safeParse(event?.payload);
    if (parsed.success) handler(parsed.data);
  });
  return () => { void unlisten?.(); };
};

const autoUpdateStatusSchema = z.object({
  enabled: z.boolean(),
  supported: z.boolean().optional().default(true),
});
const downloadedReleaseSchema = z.object({ version: z.string().min(1) });

export const getDesktopAutoUpdateEnabled = async (): Promise<boolean | null> => {
  if (!hasDesktopInvoke()) return null;
  try {
    const parsed = autoUpdateStatusSchema.safeParse(await invokeDesktop('desktop_get_auto_update'));
    return parsed.success && parsed.data.supported ? parsed.data.enabled : null;
  } catch (error) {
    console.warn('Failed to get automatic updates preference', error);
    return null;
  }
};

export const setDesktopAutoUpdateEnabled = async (enabled: boolean): Promise<boolean | null> => {
  if (!hasDesktopInvoke()) return null;
  try {
    const parsed = autoUpdateStatusSchema.safeParse(await invokeDesktop('desktop_set_auto_update', { enabled }));
    return parsed.success && parsed.data.supported ? parsed.data.enabled : null;
  } catch (error) {
    console.warn('Failed to save automatic updates preference', error);
    return null;
  }
};

export const listenDesktopUpdateDownloaded = async (
  handler: (version: string) => void,
): Promise<() => void> => {
  const bridge = getDesktopBridge();
  if (!bridge?.listen) return () => {};
  const unlisten = await bridge.listen('openchamber:update-downloaded', (evt) => {
    const parsed = downloadedReleaseSchema.safeParse(evt?.payload);
    if (parsed.success) handler(parsed.data.version);
  });
  return () => {
    void unlisten?.();
  };
};

export const claimDesktopInstallFailureNotice = async (id: string): Promise<boolean> => {
  if (!hasDesktopInvoke()) return true;
  try {
    const parsed = z.object({ claimed: z.boolean() }).safeParse(await invokeDesktop('desktop_claim_update_install_failure', { id }));
    return parsed.success ? parsed.data.claimed : true;
  } catch {
    return true;
  }
};

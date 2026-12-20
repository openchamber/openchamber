import { z } from 'zod';
import { invokeDesktop, isDesktopShell } from '@/lib/desktop';

const takePendingDesktopInstalls = async (command: string): Promise<string[]> => {
  if (!isDesktopShell()) return [];
  try {
    const parsed = z.array(z.string()).safeParse(await invokeDesktop(command));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
};

export const takePendingDesktopExtensionInstalls = (): Promise<string[]> => takePendingDesktopInstalls('desktop_take_pending_extension_installs');

export const takePendingDesktopThemeInstalls = (): Promise<string[]> => takePendingDesktopInstalls('desktop_take_pending_theme_installs');

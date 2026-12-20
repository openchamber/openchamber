import { z } from 'zod';
import { invokeDesktop, isDesktopShell } from '@/lib/desktop';

const desktopSystemIdleStateSchema = z.object({
  state: z.enum(['active', 'idle', 'locked', 'unknown']),
  active: z.boolean(),
});

type DesktopSystemIdleState = z.infer<typeof desktopSystemIdleStateSchema>;

export const getDesktopSystemIdleState = async (): Promise<DesktopSystemIdleState | null> => {
  if (!isDesktopShell()) return null;
  try {
    const parsed = desktopSystemIdleStateSchema.safeParse(
      await invokeDesktop('desktop_get_system_idle_state'),
    );
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
};

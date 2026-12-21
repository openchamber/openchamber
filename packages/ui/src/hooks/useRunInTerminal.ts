import React from 'react';
import { toast } from '@/components/ui';
import { ReplyTerminalUnsupportedError, startReplyTerminal } from '@/components/chat/markdown/replyTerminal';
import { useThemeSystem } from '@/contexts/useThemeSystem';
import { useRuntimeAPIs } from '@/hooks/useRuntimeAPIs';
import type { TerminalShell } from '@/lib/api/types';
import { useI18n } from '@/lib/i18n';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { useUIStore } from '@/stores/useUIStore';

export const useRunInTerminal = () => {
  const { t } = useI18n();
  const { terminal } = useRuntimeAPIs();
  const { currentTheme } = useThemeSystem();
  const [starting, setStarting] = React.useState(false);
  const pending = React.useRef(false);

  const run = async ({ directory, command, shell }: { directory: string; command: string; shell: TerminalShell }): Promise<string | null> => {
    if (pending.current) return null;
    pending.current = true;
    setStarting(true);
    const runtimeKey = getRuntimeKey();
    const isCurrent = () => runtimeKey === getRuntimeKey();
    try {
      return await startReplyTerminal({
        terminal,
        directory,
        command,
        shell,
        loginShells: useUIStore.getState().terminalLoginShells,
        createOptions: {
          cols: 80,
          rows: 24,
          themeMode: currentTheme.metadata.variant === 'light' ? 'light' : 'dark',
          terminalBackground: currentTheme.colors.surface.background,
          terminalForeground: currentTheme.colors.syntax.base.foreground,
        },
        isCurrent,
      });
    } catch (error) {
      if (isCurrent()) {
        toast.error(t('terminalView.error.startSessionFailed'), {
          description: error instanceof Error && !(error instanceof ReplyTerminalUnsupportedError) ? error.message : undefined,
        });
      }
      return null;
    } finally {
      pending.current = false;
      setStarting(false);
    }
  };

  return { run, starting };
};

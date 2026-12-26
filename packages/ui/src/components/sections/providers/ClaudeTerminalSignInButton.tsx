import React from 'react';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { useClaudeSignInCommand } from '@/hooks/useClaudeSignInCommand';
import { useRunInTerminal } from '@/hooks/useRunInTerminal';
import { useRuntimeAPIs } from '@/hooks/useRuntimeAPIs';
import { useI18n } from '@/lib/i18n';
import { openMobileWorkspace } from '@/lib/mobileWorkspaceTabs';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { useTerminalStore } from '@/stores/useTerminalStore';
import { useUIStore } from '@/stores/useUIStore';
import { recheckClaudeLogin, type ClaudeTerminalSignIn } from './claudeAgentLogin';

export const ClaudeTerminalSignInButton: React.FC<{ signIn: ClaudeTerminalSignIn; disabled: boolean }> = ({ signIn, disabled }) => {
  const { t } = useI18n();
  const { terminal, runtime } = useRuntimeAPIs();
  const { run, starting } = useRunInTerminal();
  const { account, directory, home } = signIn;
  const { command, shell } = useClaudeSignInCommand(home, !runtime.isVSCode);
  if (!command) return null;

  const recheckAfterSignIn = (tabId: string) => {
    const sessionId = useTerminalStore.getState().getDirectoryState(directory)?.tabs.find((tab) => tab.id === tabId)?.terminalSessionId;
    if (!sessionId) return;
    const isCurrentRuntime = captureRuntimeInstance();
    let ended = false;
    const end = () => {
      ended = true;
      subscription?.close();
    };
    let subscription: ReturnType<typeof terminal.connect> | null = null;
    subscription = terminal.connect(sessionId, {
      onEvent: (event) => {
        if (ended || (event.type !== 'exit' && event.status !== 'exited')) return;
        end();
        if (event.exitCode !== 0 || !isCurrentRuntime()) return;
        recheckClaudeLogin(signIn).catch((error) => console.error('Failed to recheck the Claude login:', error));
      },
      onError: (_error, fatal) => { if (fatal) end(); },
    }, directory);
    if (ended) subscription.close();
  };

  const start = async () => {
    const ui = useUIStore.getState();
    const tabId = await run({ directory, command, shell: shell ?? ui.terminalShell });
    if (!tabId) return;
    recheckAfterSignIn(tabId);
    if (openMobileWorkspace({ tab: 'terminal', closeSurface: true })) return;
    ui.setSettingsDialogOpen(false);
    ui.openContextPanelTab(directory, { mode: 'terminal' });
  };

  return (
    <Button
      variant="outline"
      size="sm"
      aria-busy={starting}
      disabled={disabled || starting}
      className="shrink-0 max-sm:order-last max-sm:ms-11"
      onClick={() => { void start(); }}
      aria-label={t('settings.providers.accounts.signInAria', { account: account.label })}
    >
      <ButtonFeedback state={starting ? 'pending' : null}>{t('settings.providers.accounts.signInAgain')}</ButtonFeedback>
    </Button>
  );
};

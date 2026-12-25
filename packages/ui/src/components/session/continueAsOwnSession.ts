import { toast } from '@/components/ui';
import { getRegisteredRuntimeAPIs } from '@/contexts/runtimeAPIRegistry';
import type { I18nKey } from '@/lib/i18n';
import { opencodeClient } from '@/lib/opencode/client';
import type { Session } from '@/lib/opencode/model';
import { permissionsAfterTakeOver } from '@/lib/sessionOperatorChild';
import { sidebarOpensVSCodeSessionTabs } from '@/lib/vscodeBootstrap';
import { resolveGlobalSessionDirectory } from '@/stores/globalSessionStructure';
import { forkFromLastCompletedTurn, NothingToForkError, updateSessionTitle } from '@/sync/session-actions';
import { useSessionUIStore } from '@/sync/session-ui-store';

export const continueAsOwnSession = async (subagent: Session, t: (key: I18nKey) => string, onOpened?: () => void): Promise<void> => {
  try {
    const copy = await forkFromLastCompletedTurn(subagent.id);
    if (!copy) return;
    const permissions = permissionsAfterTakeOver(copy.permissions);
    void Promise.all([
      updateSessionTitle(copy.id, subagent.title),
      permissions.length < (copy.permissions?.length ?? 0) && opencodeClient.setSessionPermissions(copy.id, permissions, resolveGlobalSessionDirectory(copy)),
    ]).catch((error) => console.warn('[continue-as-own] could not update the copy:', error));
    onOpened?.();
    if (sidebarOpensVSCodeSessionTabs()) {
      useSessionUIStore.getState().setCurrentSession(null);
      void getRegisteredRuntimeAPIs()?.vscode?.executeCommand('openchamber.openSessionInEditor', copy.id, subagent.title);
    }
  } catch (error) {
    toast.error(t(error instanceof NothingToForkError ? 'chat.chatInput.toast.forkNothingToFork' : 'chat.chatInput.toast.forkFailed'));
  }
};

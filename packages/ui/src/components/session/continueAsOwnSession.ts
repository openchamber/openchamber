import { HostRequestError } from '@openchamber/sdk';
import { toast } from '@/components/ui';
import { openSessionInSidePanel } from '@/components/session/sessionSidePanel';
import { getRegisteredRuntimeAPIs } from '@/contexts/runtimeAPIRegistry';
import { openSessionInOwner } from '@/lib/contextWindow/panel';
import { isContextWindow } from '@/lib/contextWindow/role';
import type { I18nKey } from '@/lib/i18n';
import { opencodeClient } from '@/lib/opencode/client';
import type { Session } from '@/lib/opencode/model';
import { wasPromotedBtwSession } from '@/lib/sessionBtwMetadata';
import { permissionsAfterTakeOver } from '@/lib/sessionOperatorChild';
import { sidebarOpensVSCodeSessionTabs } from '@/lib/vscodeBootstrap';
import { resolveGlobalSessionDirectory } from '@/stores/globalSessionStructure';
import { forkFromLastCompletedTurn, NothingToForkError, updateSessionTitle } from '@/sync/session-actions';
import { retry } from '@/sync/retry';
import { requestSessionMetadataUpdate } from '@/sync/session-archive-batch';
import { useSessionUIStore } from '@/sync/session-ui-store';

export const continueAsOwnSession = async (subagent: Session, t: (key: I18nKey) => string, onOpened?: () => void): Promise<void> => {
  try {
    const copy = await forkFromLastCompletedTurn(subagent.id, { select: !isContextWindow() });
    if (!copy) return;
    const directory = resolveGlobalSessionDirectory(copy);
    const permissions = permissionsAfterTakeOver(copy.permissions);
    void Promise.all([
      updateSessionTitle(copy.id, subagent.title),
      permissions.length < (copy.permissions?.length ?? 0) && opencodeClient.setSessionPermissions(copy.id, permissions, directory),
      wasPromotedBtwSession(copy) && requestSessionMetadataUpdate(copy.id, { openchamber: { btwPromoted: null } }, directory)
        .then((result) => {
          if (result.outcome !== 'updated') throw new Error(result.reason);
        }),
    ]).catch((error) => console.warn('[continue-as-own] could not update the copy:', error));
    await retry(async () => openSessionInOwner(copy.id), { retryIf: (error) => error instanceof HostRequestError && error.code === 'NO_SESSION' })
      .catch(() => openSessionInSidePanel(copy.id, subagent.directory, subagent.title));
    onOpened?.();
    if (sidebarOpensVSCodeSessionTabs()) {
      useSessionUIStore.getState().setCurrentSession(null);
      void getRegisteredRuntimeAPIs()?.vscode?.executeCommand('openchamber.openSessionInEditor', copy.id, subagent.title);
    }
  } catch (error) {
    toast.error(t(error instanceof NothingToForkError ? 'chat.chatInput.toast.forkNothingToFork' : 'chat.chatInput.toast.forkFailed'));
  }
};

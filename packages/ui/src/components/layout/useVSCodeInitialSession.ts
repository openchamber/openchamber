import React from 'react';
import { keepWorkDraftOwnSlot } from '@/lib/chatDraftPersistence';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { openSession } from '@/lib/router/openSessionFromRoute';
import { getVSCodeBootstrapConfig, getVSCodeBootstrapWorkspaceFolder } from '@/lib/vscodeBootstrap';
import { resolveGlobalSessionDirectory, useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useUIStore } from '@/stores/useUIStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { expectStartChat } from '@/sync/start-chat';
import { useDirectorySync } from '@/sync/sync-context';

export function useVSCodeInitialSession(editorReady: boolean): void {
  const bootstrap = getVSCodeBootstrapConfig();
  const initialSessionId = bootstrap?.initialSessionId?.trim() || null;
  const globalDirectory = useGlobalSessionsStore((state) => {
    const session = initialSessionId ? state.entityById.get(initialSessionId) : null;
    return session ? resolveGlobalSessionDirectory(session) : null;
  });
  const localDirectory = useDirectorySync(
    React.useCallback((state) => {
      const session = state.session.find((item) => item.id === initialSessionId);
      return session ? resolveGlobalSessionDirectory(session) : null;
    }, [initialSessionId]),
  );
  const directory = globalDirectory ?? localDirectory;
  const applied = React.useRef(false);

  React.useEffect(() => {
    if (!editorReady || applied.current) return;
    if (initialSessionId && !directory) return;
    applied.current = true;

    if (initialSessionId) {
      expectStartChat(getRuntimeKey(), initialSessionId);
      void openSession(initialSessionId, { directory });
      return;
    }

    const draft = bootstrap?.initialDraft;
    const workDraftId = bootstrap?.editorDraftId;
    if (workDraftId) keepWorkDraftOwnSlot(workDraftId);
    useSessionUIStore.getState().openNewSessionDraft({
      automatic: true,
      directoryOverride: getVSCodeBootstrapWorkspaceFolder(),
      targetFolderId: draft?.targetFolderId,
      lead: draft?.lead,
      workDraftId,
    });
    if (bootstrap?.initialComposer === 'parallel') useUIStore.getState().requestParallelComposer();
  }, [bootstrap, directory, editorReady, initialSessionId]);
}

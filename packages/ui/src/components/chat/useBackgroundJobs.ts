import React from 'react';
import { useShallow } from 'zustand/react/shallow';
import { toast } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import { opencodeClient } from '@/lib/opencode/client';
import type { RunningMediaJob } from '@/lib/opencode/background-image';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { backgroundImagesOfSessions, useBackgroundImagesStore } from '@/sync/background-images';
import { backgroundShellsOfSessions, sessionsInTree, useBackgroundShellsStore, type TrackedShell } from '@/sync/background-shells';
import { isForegroundShellStopping, useForegroundShellStoppingIds } from './message/parts/foregroundShellStop';

const useTreeIds = (sessionId: string, workingSessionIds: ReadonlySet<string>): ReadonlySet<string> => {
  const treeKey = useGlobalSessionsStore(React.useCallback((state) => (
    workingSessionIds.size === 0
      ? ''
      : sessionsInTree(workingSessionIds, sessionId, (id) => state.entityById.get(id)?.parentID ?? undefined).join('\n')
  ), [sessionId, workingSessionIds]));
  return React.useMemo(() => new Set(treeKey ? treeKey.split('\n') : []), [treeKey]);
};

export const useSessionTreeShells = (sessionId: string): TrackedShell[] => {
  const treeIds = useTreeIds(sessionId, useBackgroundShellsStore((state) => state.sessionIds));
  return useBackgroundShellsStore(useShallow(React.useCallback((state) => (
    treeIds.size === 0 ? [] : backgroundShellsOfSessions(state.byId, treeIds)
  ), [treeIds])));
};

export const useSessionTreeImages = (sessionId: string): RunningMediaJob[] => {
  const treeIds = useTreeIds(sessionId, useBackgroundImagesStore((state) => state.sessionIds));
  return useBackgroundImagesStore(useShallow(React.useCallback((state) => (
    treeIds.size === 0 ? [] : backgroundImagesOfSessions(state.byId, treeIds)
  ), [treeIds])));
};

const useStopShells = (rootSessionId: string, rootDirectory: string | undefined) => {
  const { t } = useI18n();
  const [stoppingIds, setStoppingIds] = React.useState<ReadonlySet<string>>(() => new Set());

  const stop = React.useCallback((shells: readonly TrackedShell[]) => {
    const pending = shells.filter((shell) => !stoppingIds.has(shell.id) && !isForegroundShellStopping(shell.id));
    if (pending.length === 0) return;
    setStoppingIds((current) => new Set([...current, ...pending.map((shell) => shell.id)]));
    const bySession = new Map<string, [TrackedShell, ...TrackedShell[]]>();
    for (const shell of pending) {
      const group = bySession.get(shell.sessionID);
      if (group) group.push(shell);
      else bySession.set(shell.sessionID, [shell]);
    }
    for (const [sessionID, [first, ...rest]] of bySession) {
      const sessionDirectory = sessionID === rootSessionId
        ? rootDirectory
        : useGlobalSessionsStore.getState().entityById.get(sessionID)?.directory ?? first.directory;
      const toStop = (shell: TrackedShell) => ({ shellID: shell.id, shellDirectory: shell.directory, command: shell.command });
      opencodeClient.stopBackgroundShells({
        sessionID,
        sessionDirectory,
        shells: [toStop(first), ...rest.map(toStop)],
      }).catch(() => {
        setStoppingIds((current) => {
          const next = new Set(current);
          for (const shell of [first, ...rest]) next.delete(shell.id);
          return next;
        });
        toast.error(t('chat.toolPart.background.stopFailed'));
      });
    }
  }, [rootDirectory, rootSessionId, stoppingIds, t]);

  return { stoppingIds, stop };
};

export const useShellList = (sessionId: string, directory: string | undefined) => {
  const shells = useSessionTreeShells(sessionId);
  const { stoppingIds, stop } = useStopShells(sessionId, directory);
  const foregroundStoppingIds = useForegroundShellStoppingIds();
  const [expandedIds, setExpandedIds] = React.useState<ReadonlySet<string>>(() => new Set());
  const onStop = React.useCallback((shell: TrackedShell) => stop([shell]), [stop]);
  const onToggle = React.useCallback((shellID: string) => {
    setExpandedIds((current) => {
      const next = new Set(current);
      if (next.has(shellID)) next.delete(shellID);
      else next.add(shellID);
      return next;
    });
  }, []);

  return {
    shells,
    anyExpanded: shells.some((shell) => expandedIds.has(shell.id)),
    stoppingAll: shells.length > 0 && shells.every((shell) => stoppingIds.has(shell.id) || foregroundStoppingIds.has(shell.id)),
    stopAll: () => stop(shells),
    rowProps: (shell: TrackedShell) => ({
      shell,
      fromSubagent: shell.sessionID !== sessionId,
      expanded: expandedIds.has(shell.id),
      stopping: stoppingIds.has(shell.id),
      onToggle,
      onStop,
    }),
  };
};

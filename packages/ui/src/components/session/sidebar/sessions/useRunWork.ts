import React from 'react';
import { toast } from '@/components/ui';
import { RuntimeAPIContext } from '@/contexts/runtimeAPIContext';
import { useI18n } from '@/lib/i18n';
import { archiveRun, renameRun } from '@/lib/multirun/runActions';
import type { MultiRunSummary } from '@/lib/multirun/runs';
import type { Session } from '@/lib/opencode/model';
import { leaveFinishedSessions } from '@/lib/sessionTabs';
import { isSessionInWork } from '@/lib/sessionWorkMetadata';
import { sidebarOpensVSCodeSessionTabs } from '@/lib/vscodeBootstrap';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { isChatCoveredByPage, useUIStore } from '@/stores/useUIStore';
import { guardGuestPageLeave } from '@/lib/guests/page-dirty';
import { setSessionWorkState } from '@/sync/session-actions';
import { settleRunningOperatorChildren } from '@/sync/operator-children-done';
import { useHighlightedSession } from '@/sync/session-select';
import { useSessionUIStore } from '@/sync/session-ui-store';
import type { SessionNode } from '../types';
import { normalizePath } from '../utils';

const collectRunWorkSessions = (laneNodes: readonly SessionNode[]): Session[] => {
  const sessions: Session[] = [];
  const stack = [...laneNodes];
  while (stack.length > 0) {
    const node = stack.pop();
    if (!node) continue;
    sessions.push(node.session);
    for (const child of node.children) if (!child.session.parentID) stack.push(child);
  }
  return sessions;
};

export function useRunWork(run: MultiRunSummary, laneNodes: readonly SessionNode[], onNavigate: () => void) {
  const { t } = useI18n();
  const vscodeApi = React.useContext(RuntimeAPIContext)?.vscode;
  const overviewKey = useUIStore((state) => state.runOverviewKey);
  const showsMember = useHighlightedSession((id) => id !== null && run.memberIds.includes(id));
  const chatCovered = useUIStore(isChatCoveredByPage);
  const isActive = overviewKey === run.key || (!chatCovered && showsMember);
  const sessionWorkEnabled = useUIStore((state) => state.sessionWorkEnabled);
  const workSessions = React.useMemo(() => collectRunWorkSessions(laneNodes), [laneNodes]);
  const inWorkSessions = React.useMemo(() => workSessions.filter(isSessionInWork), [workSessions]);
  const inWork = sessionWorkEnabled && inWorkSessions.length > 0;
  const [busy, setBusy] = React.useState(false);

  const openOverview = (): void => {
    const sessionId = run.fusions[0]?.sessionId ?? run.memberIds[0];
    if (sessionId && vscodeApi && sidebarOpensVSCodeSessionTabs()) {
      const title = useGlobalSessionsStore.getState().entityById.get(sessionId)?.title;
      void vscodeApi.executeCommand('openchamber.openSessionInEditor', sessionId, title, { runKey: run.key });
      return;
    }
    useUIStore.getState().setRunOverviewKey(run.key);
    onNavigate();
  };
  const open = (): void => {
    const fusionId = run.fusions[0]?.sessionId;
    if (!fusionId) {
      openOverview();
      return;
    }
    if (vscodeApi && sidebarOpensVSCodeSessionTabs()) {
      const title = useGlobalSessionsStore.getState().entityById.get(fusionId)?.title;
      void vscodeApi.executeCommand('openchamber.openSessionInEditor', fusionId, title);
      return;
    }
    guardGuestPageLeave(() => {
      useUIStore.getState().closeMainSurfaces();
      useSessionUIStore.getState().setCurrentSession(fusionId, useGlobalSessionsStore.getState().entityById.get(fusionId)?.directory ?? null);
      onNavigate();
    });
  };
  const toggleWork = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    try {
      if (inWork) {
        if (!await settleRunningOperatorChildren(inWorkSessions.map((session) => session.id))) return;
        for (const session of inWorkSessions) {
          await setSessionWorkState(session.id, normalizePath(session.directory ?? null), 'done');
        }
        leaveFinishedSessions(inWorkSessions.map((session) => session.id));
      } else {
        const first = laneNodes[0]?.session;
        if (first) await setSessionWorkState(first.id, normalizePath(first.directory ?? null), 'open');
      }
    } catch {
      toast.error(inWork ? t('sessions.sidebar.work.done.failed') : t('sessions.sidebar.work.track.failed'));
    } finally {
      setBusy(false);
    }
  };
  const rename = async (next: string): Promise<void> => {
    const title = next.trim();
    if (!title || title === run.title) return;
    const failed = await renameRun(run, title, useGlobalSessionsStore.getState().entityById);
    if (failed.length > 0) toast.error(t('multirun.overview.rename.failed'));
  };
  const archive = async (): Promise<void> => {
    setBusy(true);
    try {
      const result = await archiveRun(run);
      if (result.failedIds.length > 0) toast.error(t('multirun.overview.archive.failed'));
      else if (useUIStore.getState().runOverviewKey === run.key) useUIStore.getState().closeMainSurfaces();
    } finally {
      setBusy(false);
    }
  };

  return { isActive, sessionWorkEnabled, inWork, busy, open, openOverview, toggleWork, rename, archive };
}

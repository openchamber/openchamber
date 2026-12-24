import React from 'react';
import { useHeldChildren } from '@/sync/session-children-window';
import type { Session } from '@/lib/opencode/model';
import { ensureGlobalSessionsLoaded, useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useGlobalSessionStatusStore } from '@/sync/global-session-status';
import {
  buildSessionRetentionCandidates,
  currentRetentionAbsences,
  inWorkKeepsSessions,
  isSessionKeptByUser,
  lastRetentionRunAt,
  RETENTION_INTERVAL_MS,
  RETENTION_KEEP_RECENT,
  runSessionRetentionCleanup,
  useSessionRetentionRunStore,
} from '@/sync/session-retention';
import { isSessionWorkAutoDoneDue, runSessionWorkAutoDone } from '@/sync/session-work-auto-done';
import { useUIStore } from '@/stores/useUIStore';
import { useSessionPinnedStore } from '@/stores/useSessionPinnedStore';
import { areHostSettingsApplied, useAppliedHostSettingsStore } from '@/lib/settings/appliedHostSettings';
import { isMiniChatWindow } from '@/lib/miniChatWindow';

const EMPTY_SESSIONS: Session[] = [];
const ACTIVE_USE_WINDOW_MS = 10 * 60_000;
const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'focus', 'visibilitychange'] as const;
type CleanupOptions = { autoRun?: boolean; enabled?: boolean };

const isRunDue = (storedLastRunAt: number | null) => {
  if (isMiniChatWindow() || !areHostSettingsApplied()) return false;
  const lastRunAt = lastRetentionRunAt(storedLastRunAt);
  return lastRunAt === null || !Number.isFinite(lastRunAt) || Date.now() - lastRunAt >= RETENTION_INTERVAL_MS;
};

export const useSessionAutoCleanup = ({ autoRun = true, enabled = true }: CleanupOptions = {}) => {
  const currentSessionId = useSessionUIStore((state) => state.currentSessionId);
  const isLoading = useSessionUIStore((state) => state.isLoading);
  const autoDeleteEnabled = useUIStore((state) => state.autoDeleteEnabled);
  const autoDeleteAfterDays = useUIStore((state) => state.autoDeleteAfterDays);
  const onlyArchived = useUIStore((state) => state.sessionRetentionOnlyArchived);
  const action = useUIStore((state) => state.sessionRetentionOnlyArchived ? 'delete' : state.sessionRetentionAction);
  const autoDeleteLastRunAt = useUIStore((state) => state.autoDeleteLastRunAt);
  const sessionWorkEnabled = useUIStore((state) => state.sessionWorkEnabled);
  const sessionWorkAutoDoneDays = useUIStore((state) => state.sessionWorkAutoDoneDays);
  const workAutoDoneActive = sessionWorkEnabled && sessionWorkAutoDoneDays > 0;
  const needsGlobalSessions = enabled && (!autoRun || (autoDeleteEnabled && !isMiniChatWindow()) || workAutoDoneActive);
  const activeSessions = useGlobalSessionsStore((state) => needsGlobalSessions ? state.activeSessions : EMPTY_SESSIONS);
  const archivedSessions = useGlobalSessionsStore((state) => needsGlobalSessions ? state.archivedSessions : EMPTY_SESSIONS);
  const status = useGlobalSessionsStore((state) => state.status);
  const activeSessionIds = useGlobalSessionStatusStore((state) => state.activeSessionIds);
  const settingsApplied = useAppliedHostSettingsStore((state) => state.isCurrent);
  const isRunning = useSessionRetentionRunStore((state) => state.isRunning);
  const pinnedIds = useSessionPinnedStore((state) => state.ids);
  const workKeeps = useUIStore(inWorkKeepsSessions);
  const lastActivityAtRef = React.useRef(document.visibilityState === 'hidden' ? 0 : Date.now());
  const backoffRef = React.useRef({ failedAt: 0 });
  const attemptBackedOff = () => Date.now() - backoffRef.current.failedAt < RETENTION_INTERVAL_MS;
  const [activityTick, setActivityTick] = React.useState(0);
  const watchActivity = enabled && autoRun;

  React.useEffect(() => {
    if (!watchActivity) return;
    const onActivity = () => {
      if (document.visibilityState === 'hidden') return;
      lastActivityAtRef.current = Date.now();
      const settings = useUIStore.getState();
      const retentionDue = settings.autoDeleteEnabled && isRunDue(settings.autoDeleteLastRunAt) && !attemptBackedOff();
      const workAutoDoneDue = settings.sessionWorkEnabled && settings.sessionWorkAutoDoneDays > 0 && isSessionWorkAutoDoneDue();
      if (retentionDue || workAutoDoneDue) setActivityTick((tick) => tick + 1);
    };
    for (const type of ACTIVITY_EVENTS) window.addEventListener(type, onActivity, true);
    return () => {
      for (const type of ACTIVITY_EVENTS) window.removeEventListener(type, onActivity, true);
    };
  }, [watchActivity]);

  React.useEffect(() => {
    if (!needsGlobalSessions) return;
    if (autoRun && !isRunDue(autoDeleteLastRunAt) && !(workAutoDoneActive && isSessionWorkAutoDoneDue())) return;
    void ensureGlobalSessionsLoaded();
  }, [needsGlobalSessions, autoRun, autoDeleteLastRunAt, workAutoDoneActive, activityTick, settingsApplied]);

  const holdsEveryChild = enabled && !autoRun && status === 'ready';
  const childrenHeld = useHeldChildren(holdsEveryChild ? null : false);
  const shownStatus = childrenHeld === 'ready' ? status : childrenHeld;

  const candidates = React.useMemo(() => {
    const now = Date.now();
    return buildSessionRetentionCandidates({
      sessions: [...activeSessions, ...archivedSessions],
      currentSessionId,
      cutoffDays: autoDeleteAfterDays,
      action,
      onlyArchived,
      activeSessionIds,
      isKept: (session) => isSessionKeptByUser(session, pinnedIds, workKeeps),
      absences: autoDeleteEnabled ? currentRetentionAbsences({
        storedLastRunAt: autoDeleteLastRunAt, cutoffDays: autoDeleteAfterDays, now,
      }) : [],
      now,
    });
  }, [activeSessions, archivedSessions, currentSessionId, autoDeleteAfterDays, action, onlyArchived, activeSessionIds, pinnedIds, workKeeps,
    autoDeleteEnabled, autoDeleteLastRunAt]);

  React.useEffect(() => {
    if (!autoDeleteEnabled) backoffRef.current = { failedAt: 0 };
  }, [autoDeleteEnabled]);

  React.useEffect(() => {
    if (!enabled || !autoRun || !autoDeleteEnabled || autoDeleteAfterDays <= 0
      || isLoading || status !== 'ready' || isRunning) return;
    if (!isRunDue(autoDeleteLastRunAt) || attemptBackedOff() || Date.now() - lastActivityAtRef.current > ACTIVE_USE_WINDOW_MS) return;
    const backoff = backoffRef.current;
    void runSessionRetentionCleanup().catch((error) => {
      backoff.failedAt = Date.now();
      console.error('[SessionRetention] Cleanup failed', error);
    });
  }, [enabled, autoRun, autoDeleteEnabled, autoDeleteAfterDays, isLoading, status, isRunning, autoDeleteLastRunAt, activityTick, settingsApplied]);

  React.useEffect(() => {
    if (!enabled || !autoRun || !workAutoDoneActive || isLoading || status !== 'ready') return;
    if (!isSessionWorkAutoDoneDue() || Date.now() - lastActivityAtRef.current > ACTIVE_USE_WINDOW_MS) return;
    void runSessionWorkAutoDone().catch((error) => {
      console.error('[SessionWorkAutoDone] Auto-close failed', error);
    });
  }, [enabled, autoRun, workAutoDoneActive, sessionWorkAutoDoneDays, isLoading, status, activityTick]);

  return {
    candidates,
    isRunning,
    status: shownStatus,
    runCleanup: runSessionRetentionCleanup,
    keepRecentCount: RETENTION_KEEP_RECENT,
    action,
  };
};

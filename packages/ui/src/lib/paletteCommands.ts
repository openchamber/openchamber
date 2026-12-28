import { toast } from '@/components/ui';
import type { I18nKey, I18nParams } from '@/lib/i18n';
import { isChatDirectoryPath } from '@/lib/chatDirectories';
import { openParallelComposer } from '@/lib/multirun/openParallelComposer';
import { copySessionId, copySessionLink } from '@/lib/sessionClipboard';
import { showOpenCodeStatus } from '@/lib/openCodeStatus';
import { restartOpenCodeWithFeedback } from '@/lib/restartOpenCode';
import { sessionEvents } from '@/lib/sessionEvents';
import { isSessionPinned } from '@/lib/sessionPins';
import { isSessionInWork } from '@/lib/sessionWorkMetadata';
import { getSessionGoal } from '@/lib/sessionGoalMetadata';
import { setSessionWorkState } from '@/sync/session-actions';
import { settleRunningOperatorChildren } from '@/sync/operator-children-done';
import { toggleSessionPin } from '@/sync/session-pins';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { resolveGlobalSessionDirectory, useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import { useSessionPinnedStore } from '@/stores/useSessionPinnedStore';
import { useSessionDisplayStore } from '@/stores/useSessionDisplayStore';
import { useSessionGoalArmStore } from '@/stores/useSessionGoalArmStore';
import { selectSmallModelAvailability, useSmallModelStore } from '@/stores/useSmallModelStore';
import { selectSafetyNetAvailable, useRoutingStore } from '@/stores/useRoutingStore';
import { resolveEffectiveDirectory } from '@/hooks/useEffectiveDirectory';
import { selectGoalCheckAvailable } from '@/hooks/useSessionGoal';
import { machineProjectInView } from '@/lib/worktrees/machineProjectInView';
import { useUIStore } from '@/stores/useUIStore';

type Translate = (key: I18nKey, params?: I18nParams) => string;

type PaletteCommand = () => boolean | void;

export const addProject: PaletteCommand = () => {
  sessionEvents.requestDirectoryDialog();
};

export const openNewWorktreeDialog: PaletteCommand = () => {
  useUIStore.getState().setNewWorktreeDialogOpen(true, machineProjectInView());
};

export const showContextUsage: PaletteCommand = () => {
  const directory = resolveEffectiveDirectory();
  if (!directory) return false;
  useUIStore.getState().openContextOverview(directory);
};

export const toggleContextTab: PaletteCommand = () => {
  const directory = resolveEffectiveDirectory();
  if (!directory) return false;
  useUIStore.getState().openContextSurface(directory, 'context');
};

export const showDiagnosticTimeline: PaletteCommand = () => {
  void showOpenCodeStatus();
};

export const openOverview: PaletteCommand = () => {
  if (!useUIStore.getState().overviewFeatureAvailable) return false;
  useUIStore.getState().setOverviewOpen(true);
};

export const reloadUi: PaletteCommand = () => {
  window.location.reload();
};

export const openArchive: PaletteCommand = () => {
  const ui = useUIStore.getState();
  ui.setSessionSwitcherOpen(false);
  ui.setArchivePageOpen(true);
};

export const toggleReasoningTraces: PaletteCommand = () => {
  const ui = useUIStore.getState();
  ui.setShowReasoningTraces(!ui.showReasoningTraces);
};

const openProjectNotesTab = (tab: 'notes' | 'todos'): boolean => {
  const directory = resolveEffectiveDirectory();
  if (!directory) return false;
  const ui = useUIStore.getState();
  ui.setProjectContextTab(tab);
  ui.openContextSurface(directory, 'notes');
  return true;
};

export const openNotes: PaletteCommand = () => openProjectNotesTab('notes');

export const openTodos: PaletteCommand = () => openProjectNotesTab('todos');

export const restartOpenCode = (t: Translate): PaletteCommand => () => {
  void restartOpenCodeWithFeedback(t);
};

export const pinCurrentSession = (t: Translate): PaletteCommand => () => {
  const sessionId = useSessionUIStore.getState().currentSessionId;
  const directory = useDirectoryStore.getState().currentDirectory;
  if (!sessionId || !directory) return false;
  const failedKey = isSessionPinned(useSessionPinnedStore.getState().ids, directory, sessionId)
    ? 'sessions.sidebar.session.pin.unpinFailed'
    : 'sessions.sidebar.session.pin.pinFailed';
  void toggleSessionPin({ directory, sessionId }).catch(() => toast.error(t(failedKey)));
};

export const toggleSessionGoal: PaletteCommand = () => {
  const ui = useUIStore.getState();
  if (!ui.sessionGoalEnabled) return false;
  const arm = useSessionGoalArmStore.getState();
  if (arm.armed) {
    arm.setArmed(false);
    return;
  }
  const sessionId = useSessionUIStore.getState().currentSessionId;
  const liveGoal = sessionId
    ? getSessionGoal(useGlobalSessionsStore.getState().entityById.get(sessionId))
    : null;
  if (liveGoal && liveGoal.status !== 'complete') return false;
  const directory = useSessionUIStore.getState().currentSessionDirectory
    ?? useDirectoryStore.getState().currentDirectory;
  void useSmallModelStore.getState().ensureFresh(directory);
  const canCheck = selectGoalCheckAvailable(
    selectSafetyNetAvailable(useRoutingStore.getState()),
    ui.sessionGoalChecker,
    selectSmallModelAvailability(useSmallModelStore.getState(), directory),
  );
  if (!canCheck) {
    ui.openSettingsAt('sessions', 'sessions.small-model');
    return false;
  }
  arm.setArmed(true);
};

export const copyCurrentSessionId = (t: Translate): PaletteCommand => () => {
  const sessionId = useSessionUIStore.getState().currentSessionId;
  if (!sessionId) return false;
  void copySessionId(sessionId, t);
};

export const copyCurrentSessionLink = (t: Translate): PaletteCommand => () => {
  const sessionId = useSessionUIStore.getState().currentSessionId;
  if (!sessionId) return false;
  void copySessionLink(sessionId, t);
};

export const toggleWorkCurrentSession = (t: Translate): PaletteCommand => () => {
  if (!useUIStore.getState().sessionWorkEnabled) return false;
  const sessionId = useSessionUIStore.getState().currentSessionId;
  if (!sessionId) return false;
  const session = useGlobalSessionsStore.getState().activeSessions.find((entry) => entry.id === sessionId);
  if (!session || session.parentID) return false;
  const directory = resolveGlobalSessionDirectory(session) ?? useDirectoryStore.getState().currentDirectory;
  if (!directory || isChatDirectoryPath(directory)) return false;
  if (!useSessionDisplayStore.getState().pinnedInWork) {
    if (isSessionPinned(useSessionPinnedStore.getState().ids, directory, sessionId)) return false;
    if (useSessionUIStore.getState().worktreeMetadata.get(sessionId)?.pinnedAt !== undefined) return false;
  }
  const next = isSessionInWork(session) ? 'done' : 'open';
  void Promise.resolve(next === 'done' ? settleRunningOperatorChildren([sessionId]) : true)
    .then((go) => (go ? setSessionWorkState(sessionId, directory, next) : null))
    .catch(() => toast.error(t('sessions.sidebar.session.work.updateFailed')));
};

export const openMultiRun: PaletteCommand = () => {
  useUIStore.getState().setSessionSwitcherOpen(false);
  openParallelComposer();
};

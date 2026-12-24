import React from 'react';
import { useChatSessionSelection } from '@/components/chat/chatColumnSession';
import { useKeybinds } from '@/hooks/useKeybind';
import { useI18n } from '@/lib/i18n';
import { shortcutRegistry } from '@/lib/shortcuts';
import {
  addProject,
  copyCurrentSessionId,
  openArchive,
  openMultiRun,
  openNewWorktreeDialog,
  openNotes,
  openOverview,
  openTodos,
  pinCurrentSession,
  reloadUi,
  restartOpenCode,
  showContextUsage,
  showDiagnosticTimeline,
  toggleReasoningTraces,
  toggleSessionGoal,
  toggleWorkCurrentSession,
} from '@/lib/paletteCommands';
import { useRuntimeAPIs } from '@/hooks/useRuntimeAPIs';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useUIStore } from '@/stores/useUIStore';

export function usePanelPaletteShortcuts(): void {
  const { files } = useRuntimeAPIs();
  const { sessionId: currentSessionId } = useChatSessionSelection();
  const hasActiveProject = useProjectsStore((state) => Boolean(state.getActiveProject()));
  useKeybinds({
    find_in_files: () => {
      const state = useUIStore.getState();
      if (!files.searchContents || (!currentSessionId && !hasActiveProject)) return false;
      if (state.isCommandPaletteOpen) state.setCommandPaletteOpen(false);
      state.setFileContentSearchOpen(true);
    },
    show_context_usage: showContextUsage,
    open_notes: openNotes,
    open_todos: openTodos,
  });
}

export function usePaletteShortcuts(): void {
  const { t } = useI18n();
  const overviewAvailable = useUIStore((state) => state.overviewFeatureAvailable);
  usePanelPaletteShortcuts();
  React.useEffect(
    () => (overviewAvailable ? shortcutRegistry.register('open_overview', () => openOverview()) : undefined),
    [overviewAvailable],
  );
  useKeybinds({
    open_new_worktree_dialog: openNewWorktreeDialog,
    add_project: addProject,
    show_opencode_status: showDiagnosticTimeline,
    reload_ui: reloadUi,
    toggle_reasoning_traces: toggleReasoningTraces,
    open_archive: openArchive,
    restart_opencode: restartOpenCode(t),
    pin_current_session: pinCurrentSession(t),
    copy_current_session_id: copyCurrentSessionId(t),
    toggle_work_current_session: toggleWorkCurrentSession(t),
    toggle_session_goal: toggleSessionGoal,
    open_multi_run: openMultiRun,
  });
}

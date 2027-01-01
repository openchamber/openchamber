import React from 'react';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { Icon } from '@/components/icon/Icon';
import { toggleSidebarMachines } from '@/components/session/sidebar/list/useMachineProjects';
import { useI18n, type I18nKey } from '@/lib/i18n';
import { setPinnedInWork } from '@/lib/pinnedInWork';
import { updateDesktopSettings } from '@/lib/persistence';
import { resolveSidebarGrouping, useSessionDisplayStore } from '@/stores/useSessionDisplayStore';
import { useUIStore } from '@/stores/useUIStore';

const MENU_ITEM_CLASS = 'min-h-10 items-center justify-between';

export const MobileRowDisplayItems: React.FC<{ hasMachines: boolean }> = ({ hasMachines }) => {
  const { t } = useI18n();
  const detailedZoneRows = useSessionDisplayStore((state) => state.detailedZoneRows);
  const setDetailedZoneRows = useSessionDisplayStore((state) => state.setDetailedZoneRows);
  const groupWorktreeSessions = useSessionDisplayStore((state) => state.groupWorktreeSessions);
  const setGroupWorktreeSessions = useSessionDisplayStore((state) => state.setGroupWorktreeSessions);
  const showEmptyWorktrees = useSessionDisplayStore((state) => state.showEmptyWorktrees);
  const setShowEmptyWorktrees = useSessionDisplayStore((state) => state.setShowEmptyWorktrees);
  const worktreeNameByBranch = useSessionDisplayStore((state) => state.worktreeNameByBranch);
  const setWorktreeNameByBranch = useSessionDisplayStore((state) => state.setWorktreeNameByBranch);
  const showSubagentSessions = useSessionDisplayStore((state) => state.showSubagentSessions);
  const showOtherMachines = useSessionDisplayStore((state) => state.showOtherMachines);
  const setShowSubagentSessions = useSessionDisplayStore((state) => state.setShowSubagentSessions);
  const splitByComputer = useSessionDisplayStore((state) => state.splitByComputer);
  const setSplitByComputer = useSessionDisplayStore((state) => state.setSplitByComputer);
  const groupedByProject = useSessionDisplayStore((state) => resolveSidebarGrouping(state) === 'project');
  const pinnedInWork = useSessionDisplayStore((state) => state.pinnedInWork);
  const sessionWorkEnabled = useUIStore((state) => state.sessionWorkEnabled);

  const item = (key: string, labelKey: I18nKey, checked: boolean, toggle: () => void): React.ReactNode => (
    <DropdownMenuItem key={key} onClick={toggle} className={MENU_ITEM_CLASS}>
      <span>{t(labelKey)}</span>
      {checked ? <Icon name="check" className="size-4 text-foreground" /> : null}
    </DropdownMenuItem>
  );

  return (
    <>
      {hasMachines && groupedByProject ? item('split-by-computer', 'sessions.sidebar.header.displayMode.splitByComputer', splitByComputer, () => {
        setSplitByComputer(!splitByComputer);
        void updateDesktopSettings({ sidebarSplitByComputer: !splitByComputer });
      }) : null}
      {sessionWorkEnabled ? item('pinned-in-work', 'sessions.sidebar.header.displayMode.pinnedInWork', pinnedInWork, () => { void setPinnedInWork(!pinnedInWork); }) : null}
      {item('detailed', 'sessions.sidebar.header.displayMode.detailedZoneRows', detailedZoneRows, () => {
        setDetailedZoneRows(!detailedZoneRows);
        void updateDesktopSettings({ sidebarDetailedZoneRows: !detailedZoneRows });
      })}
      {item('group-worktrees', 'sessions.sidebar.header.displayMode.groupWorktreeSessions', groupWorktreeSessions, () => {
        setGroupWorktreeSessions(!groupWorktreeSessions);
        void updateDesktopSettings({ sidebarGroupWorktreeSessions: !groupWorktreeSessions });
      })}
      {item('empty-worktrees', 'sessions.sidebar.header.displayMode.showEmptyWorktrees', showEmptyWorktrees, () => {
        setShowEmptyWorktrees(!showEmptyWorktrees);
        void updateDesktopSettings({ sidebarShowEmptyWorktrees: !showEmptyWorktrees });
      })}
      {item('branch-names', 'sessions.sidebar.header.displayMode.worktreeNameByBranch', worktreeNameByBranch, () => {
        setWorktreeNameByBranch(!worktreeNameByBranch);
        void updateDesktopSettings({ sidebarWorktreeNameByBranch: !worktreeNameByBranch });
      })}
      {item('subagents', 'sessions.sidebar.header.displayMode.showSubagents', showSubagentSessions, () => {
        setShowSubagentSessions(!showSubagentSessions);
        void updateDesktopSettings({ sidebarShowSubagentSessions: !showSubagentSessions });
      })}
      {hasMachines ? item('machines', 'sessions.sidebar.header.displayMode.showOtherMachines', showOtherMachines, toggleSidebarMachines) : null}
    </>
  );
};

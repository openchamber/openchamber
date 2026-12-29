import { hiddenSidebarSectionsSchema, SIDEBAR_SESSION_BATCH_MAX, SIDEBAR_SESSION_BATCH_MIN, sidebarPageIdsSchema, sidebarPinListsSchema, sidebarSectionsSchema } from '@/lib/sidebarSections';
import { workstreamsSchema } from '@/lib/workstreams';
import { useSessionDisplayStore } from '@/stores/useSessionDisplayStore';

import { fromSchema, parseBoolean, parseIntegerInRange, parseOneOf } from './parsers';
import type { SettingsFieldSpec } from './registry';

type SessionDisplayState = ReturnType<typeof useSessionDisplayStore.getState>;

const sessionDisplayField = <K extends keyof SessionDisplayState>(
  key: K,
): NonNullable<SettingsFieldSpec<SessionDisplayState[K]>['ui']> => ({
  read: () => useSessionDisplayStore.getState()[key],
  write: (value) => {
    // SAFETY: a single-key patch built from the key it is typed by.
    useSessionDisplayStore.setState({ [key]: value } as Pick<SessionDisplayState, K>);
  },
  autoSave: false,
});

export const createSidebarFields = (field: <T>(spec: SettingsFieldSpec<T>) => SettingsFieldSpec<T>) => ({
  sidebarProjectDisplayMode: field({ scope: 'profile', parse: parseOneOf(['all', 'single']), ui: sessionDisplayField('projectDisplayMode') }),
  sidebarViewMode: field({ scope: 'profile', perSurface: true, parse: parseOneOf(['projects', 'timeline']), ui: sessionDisplayField('sidebarViewMode') }),
  sidebarListSessionGrouping: field({ scope: 'profile', perSurface: true, parse: parseOneOf(['project', 'time']), ui: sessionDisplayField('listSessionGrouping') }),
  sidebarGrouping: field({ scope: 'profile', perSurface: true, parse: parseOneOf(['project', 'time']), ui: sessionDisplayField('sidebarGrouping') }),
  sidebarKeepWorkInPlace: field({ scope: 'profile', perSurface: true, parse: parseBoolean, ui: sessionDisplayField('keepWorkInPlace') }),
  sidebarKeepPinnedInPlace: field({ scope: 'profile', perSurface: true, parse: parseBoolean, ui: sessionDisplayField('keepPinnedInPlace') }),
  sidebarSplitByComputer: field({ scope: 'profile', perSurface: true, parse: parseBoolean, ui: sessionDisplayField('splitByComputer') }),
  sessionWorkIncludesPinned: field({ scope: 'profile', parse: parseBoolean, ui: sessionDisplayField('pinnedInWork') }),
  sidebarSessionBatchSize: field({ scope: 'profile', parse: parseIntegerInRange(SIDEBAR_SESSION_BATCH_MIN, SIDEBAR_SESSION_BATCH_MAX), ui: sessionDisplayField('sessionBatchSize') }),
  sidebarProjectSortOrder: field({ scope: 'profile', parse: parseOneOf(['manual', 'a-z', 'z-a', 'date-added', 'recent']), ui: sessionDisplayField('projectSortOrder') }),
  sidebarShowChatsSection: field({ scope: 'profile', perSurface: true, parse: parseBoolean, ui: sessionDisplayField('showChatsSection') }),
  sidebarShowWorkSection: field({ scope: 'profile', perSurface: true, parse: parseBoolean, ui: sessionDisplayField('showWorkSection') }),
  sidebarShowPinnedSection: field({ scope: 'profile', perSurface: true, parse: parseBoolean, ui: sessionDisplayField('showPinnedSection') }),
  sidebarDetailedZoneRows: field({ scope: 'profile', perSurface: true, parse: parseBoolean, ui: sessionDisplayField('detailedZoneRows') }),
  sidebarShowSubagentSessions: field({ scope: 'profile', perSurface: true, parse: parseBoolean, ui: sessionDisplayField('showSubagentSessions') }),
  sidebarShowOtherMachines: field({ scope: 'profile', perSurface: true, parse: parseBoolean, ui: {
    ...sessionDisplayField('showOtherMachines'),
    write: (value) => useSessionDisplayStore.getState().setShowOtherMachines(value),
  } }),
  sidebarGroupWorktreeSessions: field({ scope: 'profile', perSurface: true, parse: parseBoolean, ui: sessionDisplayField('groupWorktreeSessions') }),
  sidebarWorktreeNameByBranch: field({ scope: 'profile', parse: parseBoolean, ui: sessionDisplayField('worktreeNameByBranch') }),
  sidebarSections: field({ scope: 'profile', parse: fromSchema(sidebarSectionsSchema), ui: { read: () => useSessionDisplayStore.getState().sections, write: (value) => useSessionDisplayStore.getState().setSections(value), autoSave: false } }),
  sidebarPinLists: field({ scope: 'profile', parse: fromSchema(sidebarPinListsSchema), ui: { read: () => useSessionDisplayStore.getState().pinLists, write: (value) => useSessionDisplayStore.getState().setPinLists(value), autoSave: false } }),
  workstreams: field({ scope: 'profile', parse: fromSchema(workstreamsSchema), ui: { read: () => useSessionDisplayStore.getState().workstreams, write: (value) => useSessionDisplayStore.getState().setWorkstreams(value), autoSave: false } }),
  sidebarHiddenSections: field({ scope: 'profile', perSurface: true, parse: fromSchema(hiddenSidebarSectionsSchema), ui: { read: () => useSessionDisplayStore.getState().hiddenSections, write: (value) => useSessionDisplayStore.getState().setHiddenSections(value), autoSave: false } }),
  sidebarPageOrder: field({ scope: 'profile', parse: fromSchema(sidebarPageIdsSchema), ui: { read: () => useSessionDisplayStore.getState().pageOrder, write: (value) => useSessionDisplayStore.getState().setPageOrder(value), autoSave: false } }),
  sidebarHiddenPages: field({ scope: 'profile', parse: fromSchema(sidebarPageIdsSchema), ui: { read: () => useSessionDisplayStore.getState().hiddenPages, write: (value) => useSessionDisplayStore.getState().setHiddenPages(value), autoSave: false } }),
});

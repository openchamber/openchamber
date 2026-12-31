import { isBoolean, isString } from '../shared/object-guards.js';

type ChangesViewMode = 'flat' | 'tree';
type StoredChangesView = { gitChangesViewMode?: unknown; gitChangesViewModeExplicit?: unknown };
type ChangesViewReset<Settings> = { settings: Settings; changed: boolean };
export type ChangesViewSettings = { gitChangesViewMode?: ChangesViewMode; gitChangesViewModeExplicit?: boolean };

const isChangesViewMode = (value: unknown): value is ChangesViewMode => value === 'flat' || value === 'tree';

export const sanitizeChangesViewSettings = (candidate: StoredChangesView): ChangesViewSettings => {
  const result: ChangesViewSettings = {};
  const mode = isString(candidate.gitChangesViewMode) ? candidate.gitChangesViewMode.trim() : undefined;
  if (isChangesViewMode(mode)) result.gitChangesViewMode = mode;
  if (isBoolean(candidate.gitChangesViewModeExplicit)) result.gitChangesViewModeExplicit = candidate.gitChangesViewModeExplicit;
  return result;
};

export const resetUnmarkedChangesView = <Settings extends StoredChangesView>(settings: Settings): ChangesViewReset<Settings> => {
  const { gitChangesViewMode, gitChangesViewModeExplicit } = sanitizeChangesViewSettings(settings);
  if (gitChangesViewMode === undefined || gitChangesViewModeExplicit !== undefined) return { settings, changed: false };
  return {
    settings: { ...settings, gitChangesViewMode: 'tree', gitChangesViewModeExplicit: gitChangesViewMode === 'tree' },
    changed: true,
  };
};

export const markChangesViewPick = <Changes extends ChangesViewSettings>(changes: Changes): Changes =>
  changes.gitChangesViewMode === undefined || changes.gitChangesViewModeExplicit !== undefined
    ? changes
    : { ...changes, gitChangesViewModeExplicit: true };

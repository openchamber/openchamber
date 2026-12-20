import type { UIStore } from './types';

type ChangesViewChoice = Pick<UIStore, 'gitChangesViewMode' | 'gitChangesViewModeExplicit'>;
type StoredChangesView = { gitChangesViewMode?: unknown };

export const phoneChangesViewMode = (state: ChangesViewChoice): UIStore['gitChangesViewMode'] => (
  state.gitChangesViewModeExplicit ? state.gitChangesViewMode : 'flat'
);

export const resetLocalChangesView = (stored: StoredChangesView): ChangesViewChoice => ({
  gitChangesViewMode: 'tree',
  gitChangesViewModeExplicit: stored.gitChangesViewMode === 'tree',
});

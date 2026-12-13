import { create } from 'zustand';
import { spaceIdOfDirectory } from '../locations/directoryKey';
import type { SpaceTaskTitle, SpaceCatalogProvider, SpaceCustomProvider, SpaceEntry, SpaceFailure, SpaceGrant, SpaceProgress } from './spaces-api';

export type SpaceListState = 'complete' | 'partial' | 'stale' | 'unknown';

export type SpaceMark = {
  id: string;
  name: string;
  taskTitle?: SpaceTaskTitle | null;
  state: SpaceListState;
  projectDirectory: string | null;
  directory: string | null;
};

export type SpaceAction = 'start' | 'stop' | 'restart_opencode' | 'restart' | 'setup' | 'remove';

export type SpaceUnsavedChats = { tooLarge: readonly string[]; failed: number };

export type SpaceActionState =
  | { kind: 'running'; action: SpaceAction }
  | { kind: 'failed'; action: SpaceAction; failure: SpaceFailure };

export type SpacesState = {
  spaces: ReadonlyMap<string, SpaceMark>;
  journey: ReadonlyMap<string, SpaceEntry> | null;
  progressRevision: number;
  applyJourney: (entries: readonly SpaceEntry[], revision: number) => void;
  noteProgress: (progress: SpaceProgress) => boolean;
  noteTaskTitle: (spaceId: string, taskTitle: SpaceTaskTitle | null) => boolean;
  addJourneyEntry: (entry: SpaceEntry) => void;
  noteGrantGiven: (spaceId: string, grant: SpaceGrant) => void;
  customProviders: ReadonlyMap<string, readonly SpaceCustomProvider[]>;
  noteCustomProviders: (projectDirectory: string, providers: readonly SpaceCustomProvider[]) => void;
  catalogProviders: ReadonlyMap<string, readonly SpaceCatalogProvider[]>;
  noteCatalogProviders: (projectDirectory: string, providers: readonly SpaceCatalogProvider[]) => void;
  accessDialog: { spaceId: string; providerId: string | null } | null;
  openAccessDialog: (spaceId: string, providerId?: string | null) => void;
  closeAccessDialog: () => void;
  actions: ReadonlyMap<string, SpaceActionState>;
  noteAction: (spaceId: string, state: SpaceActionState | null) => void;
  applyDialog: string | null;
  openApplyDialog: (spaceId: string) => void;
  closeApplyDialog: () => void;
  deleteDialog: string | null;
  deleteUnsaved: SpaceUnsavedChats | null;
  openDeleteDialog: (spaceId: string, unsaved?: SpaceUnsavedChats | null) => void;
  closeDeleteDialog: () => void;
  archivedNotice: string | null;
  noteChatsArchived: (name: string | null) => void;
  setupOutputDialog: string | null;
  openSetupOutputDialog: (spaceId: string) => void;
  closeSetupOutputDialog: () => void;
  actionsSheet: string | null;
  openActionsSheet: (spaceId: string) => void;
  closeActionsSheet: () => void;
  applyMarks: (marks: readonly SpaceMark[]) => void;
  noteStream: (spaceId: string, status: 'connected' | 'disconnected') => void;
  noteReachable: (spaceId: string) => void;
  resetForRuntimeSwitch: () => void;
  forgetForSwitchOff: () => void;
};

export const EMPTY_SPACE_MARKS: ReadonlyMap<string, SpaceMark> = new Map();

const progressAt = new Map<string, number>();

const routedPath = (directory: string) => {
  const folders: string[] = [];
  for (const folder of directory.trim().replace(/\\/g, '/').split('/')) {
    if (folder === '..') folders.pop();
    else if (folder !== '' && folder !== '.') folders.push(folder);
  }
  return `/${folders.join('/')}`;
};

const routesIntoSpace = (directory: string, spaceId: string) => {
  const routed = routedPath(directory);
  return routed === `/spaces/${spaceId}` || routed.startsWith(`/spaces/${spaceId}/`);
};

const decodedOnce = (directory: string) => {
  try {
    return decodeURIComponent(directory);
  } catch {
    return directory;
  }
};

const progressDirectory = (entry: SpaceEntry, { step, spaceId, directory }: SpaceProgress) => {
  if (directory === undefined) return entry.directory;
  if (spaceIdOfDirectory(directory) === spaceId && routesIntoSpace(directory, spaceId) && routesIntoSpace(decodedOnce(directory), spaceId)) return directory;
  return step === 'ready' ? null : entry.directory;
};

const withProgress = (entry: SpaceEntry, progress: SpaceProgress & { step: Exclude<SpaceProgress['step'], 'removed'> }): SpaceEntry => (progress.step === 'failed'
  ? { ...entry, state: 'failed', failure: progress.failure }
  : { ...entry, directory: progressDirectory(entry, progress), state: progress.step === 'ready' ? 'running' : 'preparing', step: progress.step === 'ready' ? null : progress.step, failure: null });

const withState = (spaces: ReadonlyMap<string, SpaceMark>, spaceId: string, state: SpaceListState): ReadonlyMap<string, SpaceMark> => {
  const current = spaces.get(spaceId);
  if (!current || current.state === state) return spaces;
  const next = new Map(spaces);
  next.set(spaceId, { ...current, state });
  return next;
};

export const useSpacesStore = create<SpacesState>((set, get) => ({
  spaces: EMPTY_SPACE_MARKS,
  journey: null,
  progressRevision: 0,
  applyJourney: (entries, revision) => set((current) => {
    const next = new Map(entries.map((entry) => [entry.id, entry]));
    for (const [spaceId, at] of progressAt) {
      const newer = current.journey?.get(spaceId);
      if (at > revision && newer) next.set(spaceId, newer);
    }
    return { journey: next };
  }),
  addJourneyEntry: (entry) => set((current) => {
    const progressRevision = current.progressRevision + 1;
    progressAt.set(entry.id, progressRevision);
    const journey = new Map(current.journey ?? []);
    journey.set(entry.id, entry);
    return { journey, progressRevision };
  }),
  noteTaskTitle: (spaceId, taskTitle) => {
    const current = get();
    const entry = current.journey?.get(spaceId);
    const mark = current.spaces.get(spaceId);
    const progressRevision = current.progressRevision + 1;
    progressAt.set(spaceId, progressRevision);
    const journey = entry ? new Map(current.journey).set(spaceId, { ...entry, taskTitle }) : current.journey;
    const spaces = mark ? new Map(current.spaces).set(spaceId, { ...mark, taskTitle }) : current.spaces;
    set({ journey, spaces, progressRevision });
    return Boolean(entry);
  },
  noteGrantGiven: (spaceId, grant) => set((current) => {
    const entry = current.journey?.get(spaceId);
    if (!entry) return current;
    const progressRevision = current.progressRevision + 1;
    progressAt.set(spaceId, progressRevision);
    const journey = new Map(current.journey);
    journey.set(spaceId, {
      ...entry,
      grants: [...entry.grants.filter((known) => known.id !== grant.id), grant],
      needsAccess: entry.needsAccess.filter((id) => id !== grant.id),
      accessFailures: grant.kind === 'domain' ? entry.accessFailures : entry.accessFailures.filter((failure) => failure.provider !== grant.provider),
    });
    return { journey, progressRevision };
  }),
  customProviders: new Map(),
  catalogProviders: new Map(),
  noteCatalogProviders: (projectDirectory, providers) => set((current) => {
    const catalogProviders = new Map(current.catalogProviders);
    catalogProviders.set(projectDirectory, providers);
    return { catalogProviders };
  }),
  noteCustomProviders: (projectDirectory, providers) => set((current) => {
    const customProviders = new Map(current.customProviders);
    customProviders.set(projectDirectory, providers);
    return { customProviders };
  }),
  accessDialog: null,
  openAccessDialog: (spaceId, providerId = null) => set({ accessDialog: { spaceId, providerId } }),
  closeAccessDialog: () => set({ accessDialog: null }),
  actions: new Map(),
  noteAction: (spaceId, state) => set((current) => {
    const actions = new Map(current.actions);
    if (state) actions.set(spaceId, state);
    else actions.delete(spaceId);
    return { actions };
  }),
  applyDialog: null,
  openApplyDialog: (spaceId) => set({ applyDialog: spaceId }),
  closeApplyDialog: () => set({ applyDialog: null }),
  deleteDialog: null,
  deleteUnsaved: null,
  openDeleteDialog: (spaceId, unsaved = null) => set({ deleteDialog: spaceId, deleteUnsaved: unsaved }),
  closeDeleteDialog: () => set({ deleteDialog: null, deleteUnsaved: null }),
  archivedNotice: null,
  noteChatsArchived: (name) => set({ archivedNotice: name }),
  setupOutputDialog: null,
  openSetupOutputDialog: (spaceId) => set({ setupOutputDialog: spaceId }),
  closeSetupOutputDialog: () => set({ setupOutputDialog: null }),
  actionsSheet: null,
  openActionsSheet: (spaceId) => set({ actionsSheet: spaceId }),
  closeActionsSheet: () => set({ actionsSheet: null }),
  noteProgress: (progress) => {
    const revision = get().progressRevision + 1;
    progressAt.set(progress.spaceId, revision);
    const entry = get().journey?.get(progress.spaceId);
    const { step } = progress;
    if (!entry || step === 'removed') {
      set({ progressRevision: revision });
      return false;
    }
    const journey = new Map(get().journey);
    journey.set(progress.spaceId, withProgress(entry, { ...progress, step }));
    set({ journey, progressRevision: revision });
    return true;
  },
  applyMarks: (marks) => set((current) => {
    const next = new Map(marks.map((mark) => [mark.id, mark]));
    if (next.size === 0 && current.spaces.size === 0) return current;
    return { spaces: next };
  }),
  noteStream: (spaceId, status) => set((current) => {
    if (status === 'connected') return current;
    return { spaces: withState(current.spaces, spaceId, 'stale') };
  }),
  noteReachable: (spaceId) => set((current) => ({ spaces: withState(current.spaces, spaceId, 'complete') })),
  resetForRuntimeSwitch: () => {
    progressAt.clear();
    journeyGeneration += 1;
    set({ spaces: EMPTY_SPACE_MARKS, journey: null, progressRevision: 0, customProviders: new Map(), catalogProviders: new Map(), accessDialog: null, actions: new Map(), applyDialog: null, deleteDialog: null, deleteUnsaved: null, archivedNotice: null, setupOutputDialog: null, actionsSheet: null });
  },
  forgetForSwitchOff: () => get().resetForRuntimeSwitch(),
}));

let journeyGeneration = 0;

export const spacesRuntimeGeneration = (): number => journeyGeneration;

export const spaceProjectDirectoryIn = (state: Pick<SpacesState, 'spaces' | 'journey'>, directory: string | null | undefined): string | null => {
  const spaceId = spaceIdOfDirectory(directory);
  if (spaceId === null) return null;
  return state.spaces.get(spaceId)?.projectDirectory ?? state.journey?.get(spaceId)?.projectDirectory ?? null;
};

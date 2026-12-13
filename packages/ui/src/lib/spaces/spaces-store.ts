
import React from 'react';
import { z } from 'zod';

import { useSessionDraftsStore } from '@/stores/useSessionDraftsStore';
import { listSpaces, readSpaceCatalogProviders, readSpaceCustomProviders, spaceTaskTitleSchema, type SpaceEntry } from './spaces-api';
import { spaceIdOfDirectory } from './space-route';
import { normalizePath } from '@/lib/pathNormalization';

import { EMPTY_SPACE_MARKS, spaceProjectDirectoryIn, spacesRuntimeGeneration, useSpacesStore, type SpaceMark, type SpacesState } from './spaces-state';
export { spaceProjectDirectoryIn, spacesRuntimeGeneration, useSpacesStore, type SpaceAction, type SpaceActionState, type SpaceMark, type SpaceUnsavedChats } from './spaces-state';

export const spaceMarkSchema = z.object({
  id: z.string().regex(/^[0-9a-f]{12}$/),
  name: z.string().default(''),
  taskTitle: spaceTaskTitleSchema.nullish(),
  state: z.enum(['complete', 'partial', 'stale', 'unknown']),
  projectDirectory: z.string().nullable().default(null),
  directory: z.string().nullable().default(null),
});

export const refreshSpacesJourney = async (): Promise<void> => {
  const generation = spacesRuntimeGeneration();
  const revision = useSpacesStore.getState().progressRevision;
  const { prepareGoneSpaceDraftMove } = await import('./space-drafts');
  const moveGoneSpaceDrafts = prepareGoneSpaceDraftMove();
  const entries = await listSpaces();
  if (generation !== spacesRuntimeGeneration()) return;
  useSpacesStore.getState().applyJourney(entries, revision);
  const listedIds = new Set(entries.map((entry) => entry.id));
  if (Array.from(useSpacesStore.getState().spaces.keys()).some((spaceId) => !listedIds.has(spaceId))) void import('@/stores/useGlobalSessionsStore').then(({ refreshGlobalSessions }) => refreshGlobalSessions()).catch(() => undefined);
  void moveGoneSpaceDrafts(listedIds);
  for (const directory of new Set(entries.flatMap((entry) => (entry.projectDirectory ? [entry.projectDirectory] : [])))) {
    if (!useSpacesStore.getState().customProviders.has(directory)) void loadSpaceCustomProviders(directory);
    if (!useSpacesStore.getState().catalogProviders.has(directory)) void loadSpaceCatalogProviders(directory);
  }
};

useSessionDraftsStore.subscribe((state, previous) => {
  const journey = useSpacesStore.getState().journey;
  if (state.drafts === previous.drafts || !journey) return;
  if (state.drafts.some((draft) => { const spaceId = spaceIdOfDirectory(draft.directory); return spaceId !== null && !journey.has(spaceId); })) void refreshSpacesJourney().catch(() => undefined);
});

const customProviderReads = new Map<string, Promise<void>>();

export const loadSpaceCustomProviders = (projectDirectory: string): Promise<void> => {
  const pending = customProviderReads.get(projectDirectory);
  if (pending) return pending;
  const generation = spacesRuntimeGeneration();
  const read = readSpaceCustomProviders(projectDirectory)
    .then((providers) => { if (generation === spacesRuntimeGeneration()) useSpacesStore.getState().noteCustomProviders(projectDirectory, providers); })
    .catch(() => undefined)
    .finally(() => { customProviderReads.delete(projectDirectory); });
  customProviderReads.set(projectDirectory, read);
  return read;
};

const catalogProviderReads = new Map<string, Promise<void>>();

export const loadSpaceCatalogProviders = (projectDirectory: string): Promise<void> => {
  const pending = catalogProviderReads.get(projectDirectory);
  if (pending) return pending;
  const generation = spacesRuntimeGeneration();
  const read = readSpaceCatalogProviders(projectDirectory)
    .then((providers) => { if (generation === spacesRuntimeGeneration()) useSpacesStore.getState().noteCatalogProviders(projectDirectory, providers); })
    .catch(() => undefined)
    .finally(() => { catalogProviderReads.delete(projectDirectory); });
  catalogProviderReads.set(projectDirectory, read);
  return read;
};

export const hasIsolatedSpaces = (): boolean => useSpacesStore.getState().spaces.size > 0;

export const getSpaceMark = (spaceId: string): SpaceMark | null => useSpacesStore.getState().spaces.get(spaceId) ?? null;

export const isStoppedSpaceEntry = (entry: SpaceEntry | undefined): boolean => entry?.state === 'exited' || entry?.state === 'missing' || entry?.state === 'unreachable';

export const isSpaceStopped = (spaceId: string): boolean => isStoppedSpaceEntry(useSpacesStore.getState().journey?.get(spaceId));

const spaceTakesNoNewSession = (entry: SpaceEntry | undefined): boolean => entry?.state === 'failed' || entry?.state === 'missing' || entry?.state === 'unreachable';

export const useSpaceTakesNoNewSession = (spaceId: string | null | undefined): boolean =>
  useSpacesStore((state) => spaceId != null && spaceTakesNoNewSession(state.journey?.get(spaceId)));

export const isSpaceDirectoryClosedToNewSessions = (directory: string | null | undefined): boolean => {
  const spaceId = spaceIdOfDirectory(directory);
  return spaceId !== null && spaceTakesNoNewSession(useSpacesStore.getState().journey?.get(spaceId));
};

export const spaceProjectDirectoryOf = (directory: string | null | undefined): string | null => spaceProjectDirectoryIn(useSpacesStore.getState(), directory);

export const useSpaceProjectDirectory = (directory: string | null | undefined): string | null =>
  useSpacesStore((state) => spaceProjectDirectoryIn(state, directory));

export const isSpaceDirectoryStopped = (directory: string | null | undefined): boolean => {
  const spaceId = spaceIdOfDirectory(directory);
  return spaceId !== null && isSpaceStopped(spaceId);
};

export const knownSpaceIds = (state: Pick<SpacesState, 'spaces' | 'journey'>): ReadonlySet<string> => (
  new Set([...state.spaces.keys(), ...(state.journey?.keys() ?? [])])
);

export const isDirectoryOfKnownSpace = (directory: string | null | undefined): boolean => {
  const spaceId = spaceIdOfDirectory(directory);
  return spaceId === null || knownSpaceIds(useSpacesStore.getState()).has(spaceId);
};

export const spaceIdsGone = (previous: ReadonlySet<string>, next: ReadonlySet<string>): string[] => (
  Array.from(previous).filter((spaceId) => !next.has(spaceId))
);

export const useSpaceDirectoryStopped = (directory: string | null | undefined): boolean => {
  const spaceId = spaceIdOfDirectory(directory);
  return useSpacesStore((state) => spaceId !== null && isStoppedSpaceEntry(state.journey?.get(spaceId)));
};

const mergeSidebarSpaces = (marks: ReadonlyMap<string, SpaceMark>, journey: ReadonlyMap<string, SpaceEntry> | null): SpaceMark[] => {
  const merged = Array.from(marks.values(), (mark) => {
    const entry = journey?.get(mark.id);
    return entry ? { ...mark, taskTitle: entry.taskTitle ?? null, directory: entry.directory ?? mark.directory } : mark;
  });
  for (const entry of journey?.values() ?? []) {
    if (marks.has(entry.id) || entry.projectDirectory === null || entry.directory === null) continue;
    merged.push({ id: entry.id, name: entry.name, taskTitle: entry.taskTitle ?? null, state: 'complete', projectDirectory: entry.projectDirectory, directory: entry.directory });
  }
  return merged;
};

export const useSidebarSpaces = (enabled = true): SpaceMark[] => {
  const marks = useSpacesStore((state) => (enabled ? state.spaces : EMPTY_SPACE_MARKS));
  const journey = useSpacesStore((state) => (enabled ? state.journey : null));
  return React.useMemo(() => mergeSidebarSpaces(marks, journey), [journey, marks]);
};

export const spacesOfProject = (journey: ReadonlyMap<string, SpaceEntry>, projectPath: string): SpaceEntry[] => {
  const project = normalizePath(projectPath);
  return Array.from(journey.values()).filter((entry) => project !== null && normalizePath(entry.projectDirectory) === project);
};

export const spacesWithoutProject = (journey: ReadonlyMap<string, SpaceEntry>): SpaceEntry[] => (
  Array.from(journey.values()).filter((entry) => entry.projectDirectory === null)
);

type SpacesJourneyRead = { journey: ReadonlyMap<string, SpaceEntry> | null; error: Error | null };

export const useSpacesJourneyRead = (): SpacesJourneyRead => {
  const journey = useSpacesStore((state) => state.journey);
  const [error, setError] = React.useState<Error | null>(null);
  React.useEffect(() => {
    let current = true;
    refreshSpacesJourney().then(
      () => { if (current) setError(null); },
      (failure: Error) => { if (current) setError(failure); },
    );
    return () => { current = false; };
  }, []);
  return { journey, error };
};

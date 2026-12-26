import React from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  NO_ROW_GUEST_MARKS,
  guestBranchMarkKey,
  guestSessionMarkKey,
  mergeRowGuestMarks,
  placeOfFolder,
  type RowGuestMark,
} from '@/lib/guests/marks';
import { keepGuestItemsInScope, toGuestScopePaths } from '@/lib/guests/folders';
import { useGuestMarksStore } from '@/lib/guests/marks-store';
import { isSameUpstream, nodeIdOfLocation } from '@/lib/locations/location';
import { traitsOf } from '@/lib/locations/traits';
import { normalizePath } from '@/lib/pathNormalization';
import { useGitBranchLabel } from '@/stores/useGitStore';

type RowGuestMarkKeys = {
  sessionId: string | null;
  projectId: string | null;
  branch: string | null;
  folder: string | null;
  containerFolder: string | null;
  scopeDirectory: string | null;
  scopeProject: string | null;
};

type SessionRowMarkPlace = {
  shown: boolean;
  sessionId: string;
  directory: string | null;
  projectId: string | null;
  projectRoot: string | null;
  worktree: { path?: string | null; branch?: string | null } | null | undefined;
  inProjectTree: boolean;
  metaBranch: string | null;
};

const useMachinePlace = (directory: string | null) => {
  const machineDirectory = nodeIdOfLocation(directory) ? directory : null;
  const checkout = useGuestMarksStore((state) => (machineDirectory ? placeOfFolder(machineDirectory, state.places)?.path ?? null : null));
  const projectId = useGuestMarksStore((state) => (machineDirectory ? placeOfFolder(machineDirectory, state.places)?.projectId ?? null : null));
  return { onMachine: machineDirectory !== null, checkout, projectId };
};

export const useSessionRowGuestMarks = (place: SessionRowMarkPlace): readonly RowGuestMark[] => {
  const off = !place.shown || traitsOf(place.directory).isolated;
  const directory = place.directory;
  const machine = useMachinePlace(off ? null : directory);
  const root = machine.onMachine ? machine.checkout : normalizePath(place.projectRoot);
  const worktreePath = normalizePath(place.worktree?.path ?? null);
  const container = off
    ? null
    : (worktreePath && isSameUpstream(worktreePath, directory) ? worktreePath : null) ?? (root && directory && (
      machine.onMachine || directory === root || (place.inProjectTree && directory.startsWith(`${root}/`))
    ) ? root : null);
  const liveBranch = useGitBranchLabel(off ? null : directory);
  const liveContainerBranch = useGitBranchLabel(container);
  const branch = off
    ? null
    : liveBranch || liveContainerBranch || place.worktree?.branch?.trim() || place.metaBranch?.trim() || null;
  return useRowGuestMarks({
    sessionId: off ? null : place.sessionId,
    projectId: off ? null : machine.onMachine ? machine.projectId : place.projectId,
    branch,
    folder: off ? null : directory,
    containerFolder: container,
    scopeDirectory: directory,
    scopeProject: place.projectRoot,
  });
};

export const useWorkRowGuestMarks = ({ space, projectId, projectPath, directory, branch }: {
  space: boolean;
  projectId: string | null;
  projectPath: string | null;
  directory: string | null;
  branch: string | null;
}): readonly RowGuestMark[] => {
  const machine = useMachinePlace(space ? null : directory);
  const liveBranch = useGitBranchLabel(space ? null : directory);
  return useRowGuestMarks({
    sessionId: null,
    projectId: space ? null : machine.onMachine ? machine.projectId : projectId,
    branch: space ? null : liveBranch || branch,
    folder: space ? null : directory,
    containerFolder: null,
    scopeDirectory: directory,
    scopeProject: projectPath,
  });
};

const useRowGuestMarks = ({ sessionId, projectId, branch, folder, containerFolder, scopeDirectory, scopeProject }: RowGuestMarkKeys): readonly RowGuestMark[] => {
  const nodeId = nodeIdOfLocation(scopeDirectory);
  const sessionKey = sessionId ? guestSessionMarkKey(nodeId, sessionId) : null;
  const ofSession = useGuestMarksStore((state) => (sessionKey ? state.bySession.get(sessionKey) : undefined) ?? NO_ROW_GUEST_MARKS);
  const fromHere = useGuestMarksStore((state) => (nodeId && sessionId ? state.bySession.get(sessionId) : undefined) ?? NO_ROW_GUEST_MARKS);
  const branchKey = projectId && branch ? guestBranchMarkKey(projectId, branch) : null;
  const ofBranch = useGuestMarksStore((state) => (branchKey ? state.byBranch.get(branchKey) : undefined) ?? NO_ROW_GUEST_MARKS);
  const ofFolder = useGuestMarksStore((state) => (folder ? state.byFolder.get(folder) : undefined) ?? NO_ROW_GUEST_MARKS);
  const container = containerFolder && containerFolder !== folder ? containerFolder : null;
  const ofContainer = useGuestMarksStore((state) => (container ? state.byFolder.get(container) : undefined) ?? NO_ROW_GUEST_MARKS);
  const lists = [ofSession, ofBranch, ofFolder, ofContainer, fromHere];
  const guests = useGuestMarksStore(useShallow((state) => (
    state.guests.filter(({ id }) => lists.some((marks) => marks.some((mark) => mark.guestId === id)))
  )));
  const machineProject = nodeId ? projectId : null;
  const scope = React.useMemo(() => toGuestScopePaths([scopeDirectory, scopeProject, machineProject]), [scopeDirectory, scopeProject, machineProject]);
  return React.useMemo(() => {
    const own = keepGuestItemsInScope(mergeRowGuestMarks([ofSession, ofBranch, ofFolder, ofContainer]), guests, scope);
    if (fromHere.length === 0) return own;
    const here = keepGuestItemsInScope(fromHere, guests, scope.filter((path) => nodeIdOfLocation(path) === null));
    return [...own, ...here.map((mark) => (mark.panel ? { ...mark, panel: false } : mark))];
  }, [ofSession, fromHere, ofBranch, ofFolder, ofContainer, guests, scope]);
};

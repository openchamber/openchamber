import React from 'react';
import type { Session } from '@/lib/opencode/model';
import { useCheckedFolders, useFolderPresenceStore } from '@/lib/locations/folderPresence';
import { upstreamKeyOf } from '@/lib/locations/location';
import { useNodesStore } from '@/lib/locations/nodes-store';
import { isChatDirectoryPath } from '@/lib/chatDirectories';
import { isSessionDirectoryAdmitted } from '@/sync/session-admission-rule';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { isSessionPinned, isSessionPinnedInMetadata } from '@/lib/sessionPins';
import { isSessionInWork } from '@/lib/sessionWorkMetadata';
import { resolveGlobalSessionDirectory } from '@/stores/useGlobalSessionsStore';
import { useSessionFoldersStore } from '@/stores/useSessionFoldersStore';
import { useSessionPinnedStore } from '@/stores/useSessionPinnedStore';
import { useGlobalSessionStatusStore } from '@/sync/global-session-status';
import { normalizePath } from '../utils';

const ARCHIVED_FOLDER_SCOPE = '__archived__';
const NONE: ReadonlySet<string> = new Set();

type PersonPlaced = { pinnedIds: ReadonlySet<string>; filed: ReadonlySet<string>; busyIds: ReadonlySet<string> };

export const goneFolderArchivedIds = (sessions: readonly Session[], gone: ReadonlySet<string>, placed: PersonPlaced): ReadonlySet<string> => {
  if (gone.size === 0) return NONE;
  const ids = new Set<string>();
  for (const session of sessions) {
    if (session.parentID || session.time?.archived) continue;
    const directory = normalizePath(resolveGlobalSessionDirectory(session));
    if (!directory || !gone.has(directory)) continue;
    const kept = placed.busyIds.has(session.id) || placed.filed.has(session.id) || isSessionInWork(session)
      || isSessionPinnedInMetadata(session) || isSessionPinned(placed.pinnedIds, directory, session.id);
    if (!kept) ids.add(session.id);
  }
  return ids.size === 0 ? NONE : ids;
};

export const useGoneFolderArchivedIds = (sessions: readonly Session[], unknownDirectories: readonly string[]): ReadonlySet<string> => {
  const missing = useFolderPresenceStore((state) => state.missing);
  const gone = React.useMemo(() => new Set(unknownDirectories.filter((directory) => missing.has(directory))), [missing, unknownDirectories]);
  const pinnedIds = useSessionPinnedStore((state) => state.ids);
  const foldersMap = useSessionFoldersStore((state) => state.foldersMap);
  const busyIds = useGlobalSessionStatusStore((state) => state.activeSessionIds);
  const filed = React.useMemo(() => new Set(Object.entries(foldersMap).flatMap(([scope, folders]) => (
    scope.startsWith(ARCHIVED_FOLDER_SCOPE) ? [] : folders.flatMap((folder) => folder.sessionIds)
  ))), [foldersMap]);
  return React.useMemo(() => goneFolderArchivedIds(sessions, gone, { pinnedIds, filed, busyIds }), [busyIds, filed, gone, pinnedIds, sessions]);
};

export const useSameFolderList = (folders: readonly string[]): readonly string[] => {
  const previousRef = React.useRef<readonly string[] | null>(null);
  return React.useMemo(() => {
    const previous = previousRef.current;
    if (previous && previous.length === folders.length && previous.every((folder, index) => folder === folders[index])) return previous;
    previousRef.current = folders;
    return folders;
  }, [folders]);
};

const underAny = (directory: string, roots: readonly string[]): boolean => roots.some((root) => directory === root || directory.startsWith(`${root}/`));

export const useGoneFolderProbe = (sessions: readonly Session[]): readonly string[] => {
  const projects = useProjectsStore((state) => state.projects);
  const worktrees = useSessionUIStore((state) => state.availableWorktreesByProject);
  const reportedCheckouts = useNodesStore((state) => state.reportedCheckouts);
  const candidates = React.useMemo(() => {
    const machineRoots = [...reportedCheckouts.values()].flat().flatMap((path) => normalizePath(path) ?? []);
    const unknown = new Set<string>();
    const checked = new Set<string>();
    for (const session of sessions) {
      if (session.parentID && !session.time?.archived) continue;
      const directory = normalizePath(resolveGlobalSessionDirectory(session));
      if (!directory || checked.has(directory)) continue;
      checked.add(directory);
      if (isChatDirectoryPath(directory)) continue;
      const upstream = upstreamKeyOf(directory);
      if (upstream === 'host' ? !isSessionDirectoryAdmitted(directory, projects, worktrees) : upstream.startsWith('node:') && !underAny(directory, machineRoots)) unknown.add(directory);
    }
    return [...unknown].sort();
  }, [projects, reportedCheckouts, sessions, worktrees]);
  const stable = useSameFolderList(candidates);
  useCheckedFolders(stable, sessions);
  return stable;
};

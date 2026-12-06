import { opencodeClient } from '@/lib/opencode/client';
import type { Session } from '@/lib/opencode/model';
import { normalizePath } from '@/lib/pathNormalization';
import { canArchiveWorktrees, snapshotGitWorktree } from '@/lib/gitApi';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { archiveWorktreeOfArchivedChats } from '@/lib/worktrees/worktreeArchive';
import { listProjectWorktrees, removeProjectWorktree, type ProjectRef } from '@/lib/worktrees/worktreeManager';
import { checkoutHoldsDirectory } from '@/lib/worktrees/worktreePaths';
import { sessionsInWorktree } from '@/lib/worktrees/worktreeUse';
import { listGlobalSessionPages, type SessionPageLister } from '@/stores/globalSessions';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { getMultiRunIdentity } from './identity';
import { locateRunMember, type RunMemberLocation } from './memberLocation';
import type { MultiRunSummary } from './runs';

const listSessionPage: SessionPageLister = (options) => opencodeClient.listSessionsPage(options);

type KeepFailureReason = 'membership-changed' | 'snapshot-failed' | 'archive-failed' | 'worktree-removal-failed';

export type KeepRunResult = {
  keptSessionId: string;
  archivedIds: string[];
  inUseIds: string[];
  failures: Array<{ sessionId: string; reason: KeepFailureReason }>;
};

export const runSnapshotRef = (run: Pick<MultiRunSummary, 'key' | 'groupSlug' | 'lanes' | 'fusions'>, sessionId: string): string => {
  const member = [...run.lanes, ...run.fusions].find((entry) => entry.sessionId === sessionId);
  const group = member?.identity.group;
  const groupPart = group?.kind === 'id' ? group.id : run.groupSlug.replace(/[^A-Za-z0-9._-]+/g, '-') || 'legacy';
  return `refs/openchamber/runs/${groupPart}/${sessionId.replace(/[^A-Za-z0-9._-]+/g, '-')}`;
};

const projectRefFor = (path: string): ProjectRef => {
  const project = useProjectsStore.getState().projects.find((entry) => normalizePath(entry.path) === path);
  return { id: project?.id ?? `path:${path}`, path };
};

export async function resolveRunMemberLocation(session: Session, run: MultiRunSummary): Promise<RunMemberLocation | null> {
  const directory = normalizePath(session.directory);
  if (!directory) return null;
  const member = [...run.lanes, ...run.fusions].find((entry) => entry.sessionId === session.id);
  return locateRunMember(directory, {
    projectPaths: useProjectsStore.getState().projects
      .map((project) => normalizePath(project.path))
      .filter((path): path is string => Boolean(path)),
    known: useSessionUIStore.getState().getWorktreeMetadata(session.id),
    legacyScope: member?.identity.group.kind === 'legacy' ? normalizePath(member.identity.group.scope) : null,
    projectRefFor,
    listWorktrees: listProjectWorktrees,
  });
}

export function worktreeHasOtherActiveChat(sessions: readonly Session[], worktreePath: string, memberId: string): boolean {
  const byId = new Map(sessions.map((session) => [session.id, session]));
  const belongsToGoneWork = (session: Session): boolean => {
    const seen = new Set<string>();
    for (let entry: Session | undefined = session; entry && !seen.has(entry.id); entry = entry.parentID ? byId.get(entry.parentID) : undefined) {
      if (entry.id === memberId || entry.time?.archived) return true;
      seen.add(entry.id);
    }
    return false;
  };
  return sessionsInWorktree(sessions, worktreePath).some((session) => !belongsToGoneWork(session));
}

export async function keepRunMember(
  run: MultiRunSummary,
  keptSessionId: string,
  sessionById: ReadonlyMap<string, Session>,
): Promise<KeepRunResult> {
  const runtimeKey = getRuntimeKey();
  const assertCurrent = () => {
    if (getRuntimeKey() !== runtimeKey) throw new Error('Runtime changed');
  };
  const result: KeepRunResult = { keptSessionId, archivedIds: [], inUseIds: [], failures: [] };
  const others = run.memberIds.filter((id) => id !== keptSessionId);
  const archivesWorktrees = canArchiveWorktrees();

  for (const sessionId of others) {
    assertCurrent();
    const cached = sessionById.get(sessionId);
    if (!cached) {
      result.failures.push({ sessionId, reason: 'membership-changed' });
      continue;
    }
    let current: Session;
    try {
      current = await opencodeClient.getSession(sessionId, cached.directory);
    } catch {
      assertCurrent();
      result.failures.push({ sessionId, reason: 'membership-changed' });
      continue;
    }
    assertCurrent();
    const location = await resolveRunMemberLocation(current, run).catch(() => null);
    assertCurrent();
    const identity = getMultiRunIdentity(current, location?.project.path ?? current.directory);
    if (identity?.key !== run.key) {
      result.failures.push({ sessionId, reason: 'membership-changed' });
      continue;
    }

    const worktree = location?.worktree ?? null;
    if (worktree && !archivesWorktrees) {
      try {
        await snapshotGitWorktree(worktree.path, { ref: runSnapshotRef(run, sessionId) });
      } catch {
        assertCurrent();
        result.failures.push({ sessionId, reason: 'snapshot-failed' });
        continue;
      }
      assertCurrent();
    }

    const archived = await useSessionUIStore.getState().archiveSessions([sessionId], { expectedRuntimeKey: runtimeKey });
    assertCurrent();
    if (!archived.archivedIds.includes(sessionId)) {
      result.failures.push({ sessionId, reason: 'archive-failed' });
      continue;
    }
    result.archivedIds.push(sessionId);
    if (!worktree || !location) continue;

    try {
      const sessions = await listGlobalSessionPages(listSessionPage, { pageSize: 500 });
      assertCurrent();
      if (worktreeHasOtherActiveChat(sessions, worktree.path, sessionId)) {
        result.inUseIds.push(sessionId);
        continue;
      }
      if (archivesWorktrees) {
        const sessionIds = [sessionId, ...sessionsInWorktree(sessions, worktree.path)
          .filter((session) => session.id !== sessionId && !session.time?.archived)
          .map((session) => session.id)];
        await archiveWorktreeOfArchivedChats({ project: location.project, worktree, sessionIds, title: current.title });
      } else {
        await removeProjectWorktree(location.project, worktree, { deleteLocalBranch: true });
      }
      assertCurrent();
      const directoryStore = useDirectoryStore.getState();
      const currentDirectory = normalizePath(directoryStore.currentDirectory);
      const removedCheckout = normalizePath(worktree.path);
      if (currentDirectory && removedCheckout && checkoutHoldsDirectory(removedCheckout, currentDirectory)) {
        directoryStore.setDirectory(location.project.path, { showOverlay: false });
      }
    } catch {
      assertCurrent();
      result.failures.push({ sessionId, reason: 'worktree-removal-failed' });
    }
  }
  return result;
}

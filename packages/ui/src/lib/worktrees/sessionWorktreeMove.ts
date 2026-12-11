import type { Session } from '@/lib/opencode/model';
import type { I18nKey } from '@/lib/i18n';
import { toast } from '@/components/ui';
import { checkIsGitRepository, getGitStatus, setGitWorktreeTitle } from '@/lib/gitApi';
import { carriedWorkTitleOwner } from '@/lib/sessionWorkTitle';
import { normalizePath } from '@/lib/pathNormalization';
import { createQuickWorktree, resolveFolderProjectRef, resolveProjectRef } from '@/lib/worktreeSessionCreator';
import { getLatestWorktreeMetadata, removeProjectWorktree, type ProjectRef } from '@/lib/worktrees/worktreeManager';
import { checkoutHoldsDirectory, findWorktreeHoldingDirectory } from '@/lib/worktrees/worktreePaths';
import { resolveWorktreeStartDirectory } from '@/lib/worktrees/worktreeStartDirectory';
import { refreshGlobalSessionsForDirectories } from '@/stores/useGlobalSessionsStore';
import { areChildSessionsWindowed } from '@/stores/childSessionsWindow';
import { isAmbiguousSendFailure } from '@/sync/send-failure-classification';
import { isSessionBusyNow, moveSessionToDirectory, readSessionsLiveActivity } from '@/sync/session-actions';
import { useSessionUIStore } from '@/sync/session-ui-store';
import type { WorktreeMetadata } from '@/types/worktree';
import { waitForWorktreeGitReady } from '@/lib/worktrees/worktreeBootstrap';
import { moveSessionsThenRemoveWorktree, WorktreeKeepStoppedError, type WorktreeKeepStop } from '@/lib/worktrees/worktreeRemovalFlow';
import { withWorktreeSessionsHeld } from '@/lib/worktrees/worktreeUse';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { opencodeClient } from '@/lib/opencode/client';
import { create } from 'zustand';
import { readGlobalSessionLineage } from '@/stores/sessionLineage';
import { ensureLineageLoaded } from '@/sync/session-children-window';

export type SessionTreeMoveMessages = {
  success: string;
  failure: string;
  outcomeUnknown: string;
};

export const buildSessionTreeMoveMessages = (
  t: (key: I18nKey) => string,
  keys: { success: I18nKey; failure: I18nKey },
): SessionTreeMoveMessages => ({
  success: t(keys.success),
  failure: t(keys.failure),
  outcomeUnknown: t('sessions.sidebar.session.moveToWorktree.outcomeUnknown'),
});

export class SessionMoveOutcomeUnknownError extends Error {
  constructor(cause: Error) {
    super(cause.message, { cause });
    this.name = 'SessionMoveOutcomeUnknownError';
  }
}

export type SessionTreeMoveIntent =
  | {
      kind: 'existing';
      root: Session;
      descendants: Session[];
      sourceDirectory: string;
      destination: WorktreeMetadata;
      messages: SessionTreeMoveMessages;
    }
  | {
      kind: 'quick';
      root: Session;
      descendants: Session[];
      sourceDirectory: string;
      messages: SessionTreeMoveMessages;
    }
  | {
      kind: 'project';
      root: Session;
      descendants: Session[];
      sourceDirectory: string;
      projectDirectory: string;
      messages: SessionTreeMoveMessages;
    };

// external: https://github.com/anomalyco/opencode/blob/v2.3.0/packages/core/src/session/move.ts OpenCode session moves leave uncommitted changes in the source worktree.
type SessionMoveState = {
  pendingSessionIds: Set<string>;
};

const useSessionMoveState = create<SessionMoveState>(() => ({
  pendingSessionIds: new Set(),
}));

export const useIsSessionWorktreeMovePending = (sessionId: string): boolean =>
  useSessionMoveState((state) => state.pendingSessionIds.has(sessionId));

const setSessionMovePending = (sessionId: string, pending: boolean): void => {
  useSessionMoveState.setState((state) => {
    if (state.pendingSessionIds.has(sessionId) === pending) return state;
    const pendingSessionIds = new Set(state.pendingSessionIds);
    if (pending) pendingSessionIds.add(sessionId);
    else pendingSessionIds.delete(sessionId);
    return { ...state, pendingSessionIds };
  });
};

const resolveSourceBranch = async (directory: string, projectDirectory: string): Promise<string> => {
  try {
    const status = await getGitStatus(directory, { mode: 'light' });
    const currentBranch = status.current?.trim();
    if (currentBranch) return currentBranch;
  } catch {
    // Fall back to discovered worktree metadata below.
  }

  const normalizedDirectory = normalizePath(directory);
  const normalizedProjectDirectory = normalizePath(projectDirectory) ?? projectDirectory;
  const worktrees = useSessionUIStore.getState().availableWorktreesByProject;
  const metadata = findWorktreeHoldingDirectory(
    worktrees.get(normalizedProjectDirectory) ?? worktrees.get(projectDirectory) ?? [],
    normalizedDirectory ?? directory,
  );
  const mappedBranch = metadata?.branch?.trim();
  if (mappedBranch) return mappedBranch;

  throw new Error('Unable to determine the current branch');
};

const assertSessionsIdle = async (sessions: Session[], sourceDirectory: string): Promise<void> => {
  const activity = await readSessionsLiveActivity(sessions.map((session) => session.id), sourceDirectory);
  if (activity === 'unknown') throw new Error('Session status is unavailable');
  if (activity === 'active') throw new Error('Session is not idle');
};

type RollbackFailure = {
  sessionId: string;
  error: Error;
};

class IncompleteRollbackError extends Error {
  readonly moveError: Error;

  constructor(message: string, cause: { moveError: Error; rollbackFailures: RollbackFailure[] }) {
    super(message, { cause });
    this.name = 'IncompleteRollbackError';
    this.moveError = cause.moveError;
  }
}

const createIncompleteRollbackError = (moveError: Error, rollbackFailures: RollbackFailure[]): Error => {
  const rollbackSummary = rollbackFailures
    .map(({ sessionId, error }) => `${sessionId}: ${error.message}`)
    .join(', ');
  return new IncompleteRollbackError(
    `Session move partially failed and could not be fully rolled back: ${moveError.message}. Rollback failures: ${rollbackSummary}`,
    { moveError, rollbackFailures },
  );
};

class TreeMoveOwnerChangedError extends Error {
  constructor() {
    super('The server changed during the session move');
    this.name = 'TreeMoveOwnerChangedError';
  }
}

const rollbackMovedSessions = async (
  sessions: Array<{ session: Session; directory: string }>,
  sourceDirectory: string,
  previousMetadata: ReadonlyMap<string, WorktreeMetadata | undefined>,
  isCurrent: () => boolean,
): Promise<RollbackFailure[]> => {
  const failures: RollbackFailure[] = [];
  for (const { session, directory } of [...sessions].reverse()) {
    if (!isCurrent()) break;
    if (isSessionBusyNow(session.id)) {
      failures.push({ sessionId: session.id, error: new Error('Session is not idle') });
      continue;
    }
    try {
      const restoredDirectory = await moveSessionToDirectory(session, directory, sourceDirectory, isCurrent);
      if (!isCurrent()) break;
      useSessionUIStore.getState().setWorktreeMetadata(session.id, previousMetadata.get(session.id) ?? null, restoredDirectory);
    } catch (error) {
      failures.push({
        sessionId: session.id,
        error: error instanceof Error ? error : new Error(String(error)),
      });
    }
  }
  return failures;
};

const removeFailedWorktree = async (
  project: ProjectRef,
  worktree: WorktreeMetadata,
  moveError: Error,
): Promise<never> => {
  try {
    await removeProjectWorktree(project, worktree, { deleteLocalBranch: true });
  } catch {
    throw new Error(`Session move failed and the new worktree could not be removed: ${moveError.message}`);
  }
  throw moveError;
};

const refreshMovedDirectories = async (sourceDirectory: string, destinationDirectory: string | undefined): Promise<void> => {
  const directories = destinationDirectory ? [sourceDirectory, destinationDirectory] : [sourceDirectory];
  try {
    await refreshGlobalSessionsForDirectories(directories);
  } catch (error) {
    console.warn('[session-worktree-move] Failed to refresh moved sessions', error);
  }
};

const moveSessionTreeTransaction = async (
  input: {
    root: Session;
    descendants: Session[];
    sourceDirectory: string;
  },
  prepareDestination: (isCurrent: () => boolean) => Promise<{
    directory: string;
    metadata: WorktreeMetadata | null;
    onMoveFailure?: (error: Error) => Promise<never>;
  }>,
  options: {
    assertIdle?: (sessions: Session[]) => Promise<void>;
    isCurrent?: () => boolean;
  } = {},
): Promise<string> => {
  const assertIdle = options.assertIdle ?? ((sessions: Session[]) => assertSessionsIdle(sessions, input.sourceDirectory));
  const isCurrent = options.isCurrent ?? captureRuntimeInstance();
  const assertCurrent = () => {
    if (!isCurrent()) throw new TreeMoveOwnerChangedError();
  };
  if (useSessionMoveState.getState().pendingSessionIds.has(input.root.id)) {
    throw new Error('Session move already in progress');
  }
  setSessionMovePending(input.root.id, true);

  try {
    const sessions = [...input.descendants, input.root];
    const previousMetadata = new Map(
      sessions.map((session) => [
        session.id,
        useSessionUIStore.getState().getWorktreeMetadata(session.id),
      ]),
    );
    await assertIdle(sessions);
    assertCurrent();

    let destination: Awaited<ReturnType<typeof prepareDestination>> | null = null;
    let rootDirectory: string | null = null;
    const moved: Array<{ session: Session; directory: string }> = [];
    let moveOutcomeUnknown = false;
    try {
      destination = await prepareDestination(isCurrent);
      for (const [index, session] of sessions.entries()) {
        assertCurrent();
        await assertIdle(sessions.slice(index));
        assertCurrent();
        let placedDirectory: string;
        try {
          placedDirectory = await moveSessionToDirectory(session, input.sourceDirectory, destination.directory, isCurrent);
        } catch (error) {
          if (isAmbiguousSendFailure(error)) moveOutcomeUnknown = true;
          throw error;
        }
        moved.push({ session, directory: placedDirectory });
        assertCurrent();
        if (session.id === input.root.id) {
          rootDirectory = placedDirectory;
          continue;
        }
        useSessionUIStore.getState().setWorktreeMetadata(session.id, destination.metadata ? getLatestWorktreeMetadata(destination.metadata) : null, placedDirectory);
      }
    } catch (error) {
      const moveError = error instanceof Error ? error : new Error(String(error));
      if (!isCurrent()) throw new TreeMoveOwnerChangedError();
      const rollbackFailures = await rollbackMovedSessions(
        moved,
        input.sourceDirectory,
        previousMetadata,
        isCurrent,
      );
      if (!isCurrent()) throw new TreeMoveOwnerChangedError();
      if (moveOutcomeUnknown) {
        await refreshMovedDirectories(input.sourceDirectory, destination?.directory);
      }
      if (rollbackFailures.length > 0) {
        throw createIncompleteRollbackError(moveError, rollbackFailures);
      }
      // external: https://github.com/anomalyco/opencode/blob/v2.3.0/packages/core/src/session/move.ts A lost response does not cancel an admitted OpenCode session move.
      if (destination?.onMoveFailure && !moveOutcomeUnknown) {
        return destination.onMoveFailure(moveError);
      }
      if (destination?.onMoveFailure && moveOutcomeUnknown) {
        throw new SessionMoveOutcomeUnknownError(moveError);
      }
      throw moveError;
    }
    assertCurrent();
    const placedRootDirectory = rootDirectory ?? destination.directory;
    useSessionUIStore.getState().setWorktreeMetadata(input.root.id, destination.metadata ? getLatestWorktreeMetadata(destination.metadata) : null, placedRootDirectory);

    await refreshMovedDirectories(input.sourceDirectory, placedRootDirectory);
    return placedRootDirectory;
  } finally {
    setSessionMovePending(input.root.id, false);
  }
};

export const moveSessionTreeToExistingWorktree = async (input: {
  root: Session;
  descendants: Session[];
  sourceDirectory: string;
  destination: WorktreeMetadata;
}): Promise<string> => {
  const normalizedSourceDirectory = normalizePath(input.sourceDirectory) ?? input.sourceDirectory;
  const normalizedDestinationDirectory = normalizePath(input.destination.path) ?? input.destination.path;
  if (checkoutHoldsDirectory(normalizedDestinationDirectory, normalizedSourceDirectory)) {
    throw new Error('Source and destination are the same');
  }
  if (input.destination.worktreeStatus !== 'ready') {
    throw new Error('Destination worktree is not ready');
  }

  return moveSessionTreeTransaction(input, async (isCurrent) => {
    const project = await resolveFolderProjectRef(input.sourceDirectory);
    return {
      directory: project ? await resolveWorktreeStartDirectory(project, input.destination.path, isCurrent) : input.destination.path,
      metadata: input.destination,
    };
  });
};

const moveSessionTreeToProject = async (input: {
  root: Session;
  descendants: Session[];
  sourceDirectory: string;
  projectDirectory: string;
}): Promise<string> => {
  if ((normalizePath(input.sourceDirectory) ?? input.sourceDirectory) === (normalizePath(input.projectDirectory) ?? input.projectDirectory)) {
    throw new Error('Source and destination are the same');
  }
  return moveSessionTreeTransaction(input, async () => ({ directory: input.projectDirectory, metadata: null }));
};

const assertSessionsIdleToKeep = (sourceDirectory: string) => async (sessions: Session[]): Promise<void> => {
  const activity = await readSessionsLiveActivity(sessions.map((session) => session.id), sourceDirectory);
  if (activity === 'unknown') throw new WorktreeKeepStoppedError('unknown');
  if (activity === 'active') throw new WorktreeKeepStoppedError('busy');
};

const MOVE_CONFIRM_TIMEOUT_MS = 10_000;
const MOVE_CONFIRM_POLL_MS = 200;

// external: https://github.com/anomalyco/opencode/blob/v2.3.0/packages/core/src/session/move.ts OpenCode acknowledges queued session moves before their destination is applied.
const waitUntilSessionsMoved = async (
  targets: readonly { sessionId: string; directory: string }[],
  isCurrent: () => boolean,
  timeoutMs = MOVE_CONFIRM_TIMEOUT_MS,
): Promise<boolean> => {
  const startedAt = Date.now();
  const deadline = new AbortController();
  const expired = new Promise<false>((resolve) => {
    deadline.signal.addEventListener('abort', () => resolve(false), { once: true });
  });
  const timer = setTimeout(() => deadline.abort(), timeoutMs);
  const readPlaced = async (target: { sessionId: string; directory: string }): Promise<boolean> => {
    try {
      const session = await opencodeClient.getSession(target.sessionId, target.directory, deadline.signal);
      return normalizePath(session.directory) === normalizePath(target.directory);
    } catch {
      return false;
    }
  };
  try {
    let pending = [...targets];
    while (pending.length > 0) {
      if (!isCurrent()) return false;
      const reads = await Promise.race([Promise.all(pending.map(readPlaced)), expired]);
      if (!reads || !isCurrent()) return false;
      pending = pending.filter((_, index) => !reads[index]);
      if (pending.length === 0) return true;
      if (deadline.signal.aborted || Date.now() - startedAt >= timeoutMs) return false;
      const resumed = await Promise.race([
        new Promise<true>((resolve) => setTimeout(() => resolve(true), MOVE_CONFIRM_POLL_MS)),
        expired,
      ]);
      if (!resumed) return false;
    }
    return true;
  } finally {
    clearTimeout(timer);
    deadline.abort();
  }
};

export const moveWorktreeSessionsThenRemove = (input: {
  worktreePath: string;
  projectDirectory: string;
  readSessions: () => readonly Session[];
  removeWorktree: () => Promise<boolean>;
}): Promise<{ removed: boolean }> => withWorktreeSessionsHeld(input.worktreePath, () => {
  const worktreePath = normalizePath(input.worktreePath) ?? input.worktreePath;
  const isCurrent = captureRuntimeInstance();
  return moveSessionsThenRemoveWorktree({
    worktreePath,
    readSessions: input.readSessions,
    readActivity: (sessions) => readSessionsLiveActivity(sessions.map((session) => session.id), worktreePath),
    resolveDestination: async (directory) => {
      const projectPath = normalizePath((await resolveFolderProjectRef(directory))?.path ?? null);
      return projectPath && !checkoutHoldsDirectory(worktreePath, projectPath) ? projectPath : input.projectDirectory;
    },
    moveTree: async (tree) => {
      try {
        await moveSessionTreeTransaction(
          tree,
          async () => ({ directory: tree.projectDirectory, metadata: null }),
          { assertIdle: assertSessionsIdleToKeep(tree.sourceDirectory), isCurrent },
        );
      } catch (error) {
        if (!isCurrent()) throw new WorktreeKeepStoppedError('switched');
        const moveError = error instanceof IncompleteRollbackError ? error.moveError : error;
        if (moveError instanceof Error && isAmbiguousSendFailure(moveError)) throw new SessionMoveOutcomeUnknownError(moveError);
        throw error;
      }
    },
    confirmMoves: (moves) => waitUntilSessionsMoved(moves.flatMap((move) => [move.root, ...move.descendants]
      .map((session) => ({ sessionId: session.id, directory: move.projectDirectory }))), isCurrent),
    removeWorktree: input.removeWorktree,
    isCurrent,
  });
});

const KEEP_STOP_KEYS = {
  busy: 'sessions.sidebar.work.archive.keptRunning',
  unknown: 'sessions.sidebar.work.archive.keptUnknown',
  added: 'sessions.sidebar.dialogs.worktreeDelete.keepAdded',
  unconfirmed: 'sessions.sidebar.dialogs.worktreeDelete.keepUnconfirmed',
  switched: 'sessions.sidebar.dialogs.worktreeDelete.keepSwitched',
} satisfies Record<WorktreeKeepStop, I18nKey>;

export const describeWorktreeKeepError = (error: Error, t: (key: I18nKey) => string): string | null => {
  if (error instanceof WorktreeKeepStoppedError) return t(KEEP_STOP_KEYS[error.reason]);
  if (error instanceof SessionMoveOutcomeUnknownError) return t('sessions.sidebar.dialogs.worktreeDelete.keepOutcomeUnknown');
  return null;
};

const moveSessionTreeToQuickWorktree = async (input: {
  root: Session;
  descendants: Session[];
  sourceDirectory: string;
  isCurrent: () => boolean;
}): Promise<string> => {
  const directory = await moveSessionTreeTransaction(input, async (isCurrent) => {
    const project = resolveProjectRef(input.sourceDirectory);
    if (!project) throw new Error('Unable to find the project for this session');

    const sourceBranch = await checkIsGitRepository(input.sourceDirectory) && isCurrent()
      ? await resolveSourceBranch(input.sourceDirectory, project.path)
      : null;
    if (!isCurrent()) throw new TreeMoveOwnerChangedError();
    const worktree = await createQuickWorktree(project, { startRef: sourceBranch || undefined, isCurrentVisit: isCurrent });
    if (!isCurrent()) throw new TreeMoveOwnerChangedError();
    if (!worktree) throw new Error('Worktree creation cancelled');
    try {
      await waitForWorktreeGitReady(worktree.path);
    } catch (error) {
      if (!isCurrent()) throw new TreeMoveOwnerChangedError();
      const setupError = error instanceof Error ? error : new Error(String(error));
      return removeFailedWorktree(project, worktree, setupError);
    }
    if (!isCurrent()) throw new TreeMoveOwnerChangedError();
    const folderProject = await resolveFolderProjectRef(input.sourceDirectory) ?? project;
    return {
      directory: await resolveWorktreeStartDirectory(folderProject, worktree.path, isCurrent),
      metadata: worktree,
      onMoveFailure: async (error) => removeFailedWorktree(project, worktree, error),
    };
  }, { isCurrent: input.isCurrent });
  const taskTitle = input.root.title?.trim();
  if (taskTitle && input.isCurrent()) {
    await setGitWorktreeTitle(directory, taskTitle, carriedWorkTitleOwner(input.root.metadata), input.root.id).catch((error) => {
      console.warn('[session-worktree-move] Failed to carry the task name into the new worktree', error);
    });
  }
  return directory;
};

const executeSessionTreeMove = (intent: SessionTreeMoveIntent): void => {
  const isCurrent = captureRuntimeInstance();
  const movePromise = intent.kind === 'existing'
    ? moveSessionTreeToExistingWorktree({
        root: intent.root,
        descendants: intent.descendants,
        sourceDirectory: intent.sourceDirectory,
        destination: intent.destination,
      })
    : intent.kind === 'project'
    ? moveSessionTreeToProject({
        root: intent.root,
        descendants: intent.descendants,
        sourceDirectory: intent.sourceDirectory,
        projectDirectory: intent.projectDirectory,
      })
    : moveSessionTreeToQuickWorktree({
        root: intent.root,
        descendants: intent.descendants,
        sourceDirectory: intent.sourceDirectory,
        isCurrent,
      });

  void movePromise
    .then(() => { if (isCurrent()) toast.success(intent.messages.success); })
    .catch((error) => {
      if (error instanceof TreeMoveOwnerChangedError || !isCurrent()) return;
      const failure = error instanceof Error ? error : new Error(String(error));
      toast.error(intent.messages.failure, {
        description: failure instanceof SessionMoveOutcomeUnknownError ? intent.messages.outcomeUnknown : failure.message,
      });
    });
};

const loadingMoveRoots = new Set<string>();

const withLoadedDescendants = (intent: SessionTreeMoveIntent): SessionTreeMoveIntent => ({
  ...intent,
  descendants: readGlobalSessionLineage().descendantsOf(intent.root.id, 'active').filter((session) => session.id !== intent.root.id),
});

export const requestSessionTreeMove = (intent: SessionTreeMoveIntent): void => {
  const rootId = intent.root.id;
  if (useSessionMoveState.getState().pendingSessionIds.has(rootId) || loadingMoveRoots.has(rootId)) return;
  if (!areChildSessionsWindowed()) {
    executeSessionTreeMove(intent);
    return;
  }
  loadingMoveRoots.add(rootId);
  const isCurrent = captureRuntimeInstance();
  void ensureLineageLoaded([rootId])
    .then((loaded) => {
      if (!isCurrent()) return;
      if (!loaded) {
        toast.error(intent.messages.failure);
        return;
      }
      if (!useSessionMoveState.getState().pendingSessionIds.has(rootId)) executeSessionTreeMove(withLoadedDescendants(intent));
    })
    .finally(() => { loadingMoveRoots.delete(rootId); });
};

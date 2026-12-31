import path from 'node:path';
import { OpenChamberControlError, asControlError, controlErrorFields } from '../openchamber-control/error.js';
import type { ControlErrorStash } from '../openchamber-control/error.js';
import type { StartDirectoryResult } from './worktree-start-directory.js';
import { binding } from '../../native.js';
import type { MoveWorktreeResult, SessionMoveWorktree, MoveWorktreeInput, createSessionWorktreeMover as factory } from '../../../contracts/lib/openchamber-sessions/worktree-move.js';
export type * from '../../../contracts/lib/openchamber-sessions/worktree-move.js';
type Options = Parameters<typeof factory>[0];
type Setup = Awaited<ReturnType<NonNullable<Options['resolveWorktreeSetup']>>>;
type Checkout = Parameters<Options['createWorktree']>[1];
type Move = { sessionId: string; directory: string; name: string; startRef?: string; existingBranch?: string; branchName?: string; paths: string[] };
const prepare = binding<(input: MoveWorktreeInput) => Move | {error: string}>('sessionRuntime.moveInput');
const reference = binding<(branches: Awaited<ReturnType<Options['getBranches']>>) => string>('sessionRuntime.startRef');
const checkout = binding<(move: Move, ref: string | null, setup: Setup) => Checkout>('sessionRuntime.checkout');
const moved = binding<(move: Move, worktree: SessionMoveWorktree, checkout: Checkout, start: StartDirectoryResult,
  stash: ControlErrorStash | null, retained: string | undefined, untrusted: string[]) => MoveWorktreeResult>('sessionRuntime.moveResult');
const findNew = binding<(rows: ControlErrorStash[], previous: Set<string>, message: string) => ControlErrorStash | null>('sessionRuntime.stash');
export const createSessionWorktreeMover: typeof factory = dependencies => {
  const {
    createWorktree,
    waitForWorktreeReady,
    resolveStartDirectory,
    hydrateCheckout,
    bootstrapStore,
    stashPush,
    getPathsWithoutChanges,
    stashApply,
    stashDrop,
    listStashes,
    getBranches,
    resolvePrimaryWorktreeRoot,
    moveSession,
    resolveWorktreeSetup = async (): Promise<Setup> => ({ startCommand: '', untrustedSkipped: [] }),
    warn = (message, error) => console.warn(message, error instanceof Error ? error.message : String(error)),
  } = dependencies;

  const resolveDefaultStartRef = async (root: string) => reference(await getBranches(root, {remote:'local'}));
  const waitingWorktrees = new Map<string, SessionMoveWorktree>();
  const carryChanges = async ({ source, destination, sessionId, name, paths }: { source: string; destination: string; sessionId: string; name: string; paths: string[] }) => {
    const message = `OpenChamber: session ${sessionId} moved to worktree ${name}`;
    const before = new Set((await listStashes(source)).map((entry) => entry.hash));
    await stashPush(source, { message, paths: paths.map((filePath) => path.resolve(source, filePath)) });
    let stash;
    try {
      stash = findNew(await listStashes(source), before, message);
    } catch (error) {
      throw new OpenChamberControlError(
        `The stash list could not be read after stashing the uncommitted changes: ${error instanceof Error ? error.message : String(error)}. If git stash list shows "${message}", the changes are there`,
        500,
      );
    }
    if (!stash) return null;
    try {
      await stashApply(destination, { ref: stash.hash });
    } catch (error) {
      throw new OpenChamberControlError(
        `The uncommitted changes do not apply in the new worktree: ${error instanceof Error ? error.message : String(error)}`,
        409,
        { stash },
      );
    }
    return stash;
  };

  const dropStash = async (directory: string, stash: ControlErrorStash) => {
    try {
      await stashDrop(directory, { ref: stash.hash });
    } catch (error) {
      if (controlErrorFields(error)?.code === 'STASH_NOT_LISTED') return;
      throw error;
    }
  };

  const move = async (input: MoveWorktreeInput): Promise<MoveWorktreeResult> => {
    const request = prepare(input);
    if ('error' in request) throw new OpenChamberControlError(request.error, 400);
    const { sessionId, directory: source, name, existingBranch, paths } = request;
    if (paths.length > 0) {
      const unchanged = await getPathsWithoutChanges(source, paths);
      if (unchanged.length > 0) {
        throw new OpenChamberControlError(`carry paths have no uncommitted changes or cannot be resolved by git: ${unchanged.join(', ')}`, 400);
      }
    }

    const { root } = await resolvePrimaryWorktreeRoot(source);
    const startRef = existingBranch ? null : request.startRef ?? await resolveDefaultStartRef(root);
    const setup = await resolveWorktreeSetup(source);
    const worktreeInput = checkout(request, startRef, setup);
    let worktree: SessionMoveWorktree;
    const waitingKey = JSON.stringify([sessionId, source, root, worktreeInput]);
    const waiting = waitingWorktrees.get(waitingKey);
    waitingWorktrees.delete(waitingKey);
    const retained = waiting && await resolvePrimaryWorktreeRoot(waiting.path)
      .then((found) => found?.root === root, () => false);
    if (retained) {
      worktree = waiting;
    } else {
      try {
        worktree = await createWorktree(root, worktreeInput, {
          bootstrapStore,
          hydrateCheckout: ({ directory, parentRemoteName }) => hydrateCheckout({ directory, parentDirectory: root, parentRemoteName }),
        });
      } catch (error) {
        throw asControlError(error, 'Failed to create the worktree');
      }
    }

    let stash: ControlErrorStash | null = null;
    let start: StartDirectoryResult = { directory: worktree.path, fallback: null };
    let setupStillRunning = false;
    try {
      ({ setupStillRunning } = await waitForWorktreeReady(worktree.path));
      if (!setupStillRunning) {
        start = await resolveStartDirectory({ sourceDirectory: source, worktreeRoot: worktree.path });
        if (paths.length > 0) stash = await carryChanges({ source, destination: worktree.path, sessionId, name, paths });
        await moveSession(sessionId, start.directory);
      }
    } catch (error) {
      const failure = asControlError(error, 'Failed to move the session into the worktree');
      const keptWorktree = `The worktree was kept at ${worktree.path} to preserve any files created there.`;
      const pending = stash ?? failure.stash ?? null;
      let dropFailure: string | null = null;
      if (pending) {
        try {
          await stashApply(source, { ref: pending.hash });
        } catch (restoreError) {
          throw new OpenChamberControlError(
            `${failure.message}. ${keptWorktree} The uncommitted changes are kept in git stash ${pending.hash} (${pending.message}); restoring them failed: ${(restoreError instanceof Error ? restoreError.message : String(restoreError)).trim()}`,
            500,
          );
        }
        dropFailure = await dropStash(source, pending).then(() => null, (error) => (error instanceof Error ? error.message : String(error)).trim());
      }
      if (pending && dropFailure) {
        throw new OpenChamberControlError(
          `${failure.message}. ${keptWorktree} The uncommitted changes are back in ${source}, but their stash ${pending.hash} (${pending.message}) could not be dropped: ${dropFailure}`,
          failure.statusCode,
        );
      }
      failure.message = `${failure.message}. ${keptWorktree}`;
      throw failure;
    }

    if (setupStillRunning) {
      waitingWorktrees.set(waitingKey, worktree);
      throw new OpenChamberControlError(
        `The project's setup commands are still running in ${worktree.path}, so session ${sessionId} stayed in ${source} and no files were carried. Call session.moveToWorktree again with the same worktree to move in once they finish`,
        503,
        { partial: true, partialAction: 'worktree-setup-running', directory: worktree.path },
      );
    }

    let stashNotDropped: string | undefined;
    if (stash) {
      await dropStash(root, stash).catch((error) => {
        warn(`The moved changes are applied, but their stash ${stash.hash} (${stash.message}) could not be dropped:`, error);
        stashNotDropped = `The changes moved, but their stash ${stash.hash} (${stash.message}) could not be dropped: ${(error instanceof Error ? error.message : String(error)).trim()}`;
      });
    }

    return moved(request, worktree, worktreeInput, start, stash, stashNotDropped, setup.untrustedSkipped);
  };
  return { move, resolveDefaultStartRef };
};

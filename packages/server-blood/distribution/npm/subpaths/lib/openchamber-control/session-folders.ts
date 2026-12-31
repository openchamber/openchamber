import { randomUUID } from 'node:crypto';
import { binding } from '../../native.js';
import { resolveWorktreeTopLevel } from '../git/index.js';
import { SessionFoldersError } from '../session-folders/store.js';
import { OpenChamberControlError, asControlError } from './error.js';
import type * as Folders from '../../../contracts/lib/openchamber-control/session-folders.js';

export type { FolderPlacement, FolderRef, FolderTarget, SessionFolderActionsDependencies } from '../../../contracts/lib/openchamber-control/session-folders.js';
export const normalizeFolderPath = binding<typeof Folders.normalizeFolderPath>('controlService.normalize');
export const worktreeFolderMemberId = binding<typeof Folders.worktreeFolderMemberId>('controlService.member');

const open = binding<(deps: Folders.SessionFolderActionsDependencies & {
  OpenChamberControlError: typeof OpenChamberControlError;
  folderError: (cause: unknown, fallback: string) => Error;
}) => ReturnType<typeof Folders.createSessionFolderActions>>('controlService.folders');

export const createSessionFolderActions: typeof Folders.createSessionFolderActions = deps => open({
  ...deps,
  createId: deps.createId ?? (() => randomUUID()),
  resolveWorktreeRoot: deps.resolveWorktreeRoot ?? (async directory => (await resolveWorktreeTopLevel(directory))?.root ?? null),
  OpenChamberControlError,
  folderError: (cause, fallback) => cause instanceof SessionFoldersError
    ? new OpenChamberControlError(cause.message, cause.status) : asControlError(cause, fallback),
});

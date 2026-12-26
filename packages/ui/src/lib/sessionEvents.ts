import type { Session } from '@/lib/opencode/model';
import { isFinalToolStatus, type Part, type ToolPart } from '@/lib/opencode/model';
import { isExecuteTool, isFileChangeTool, isShellTool } from '@/lib/opencode/tools';
import { mayRunGitAction } from '@/lib/gitCommands';
import { notifyGitStatusInvalidated, type GitStatusChange } from '@/lib/gitStatusInvalidation';
import type { WorktreeMetadata } from '@/types/worktree';

type SessionDeleteRequest = {
  sessions: Session[];
  mode?: 'session' | 'worktree';
  worktree?: WorktreeMetadata | null;
  skipDialogIfSafe?: boolean;
};

type DeleteListener = (request: SessionDeleteRequest) => void;
type DirectoryListener = () => void;
type GitRefreshHint = { directory: string; paths?: string[] };
type GitRefreshListener = (hint: GitRefreshHint) => void;

const deleteListeners = new Set<DeleteListener>();
const directoryListeners = new Set<DirectoryListener>();
const gitRefreshListeners = new Set<GitRefreshListener>();
const imageListeners = new Set<(sessionId: string) => void>();
const isGitMutatingTool = (tool: string): boolean =>
  isFileChangeTool(tool) || isShellTool(tool) || isExecuteTool(tool);
const TOOL_GIT_REFRESH_WINDOW_MS = 250;
const pendingToolGitRefreshes = new Map<string, { timer: ReturnType<typeof setTimeout>; change: GitStatusChange }>();

const changeOf = ({ tool, state }: ToolPart): GitStatusChange => {
  if (isFileChangeTool(tool)) return 'files';
  const command = Object.values(state.input).filter((value) => typeof value === 'string').join('\n');
  return command === '' || mayRunGitAction(command) ? 'git-action' : 'files';
};

export const sessionEvents = {
  onImagesChanged(listener: (sessionId: string) => void) {
    imageListeners.add(listener);
    return () => { imageListeners.delete(listener); };
  },
  imagesChanged(sessionId: string) {
    imageListeners.forEach((listener) => listener(sessionId));
  },
  onDeleteRequest(listener: DeleteListener) {
    deleteListeners.add(listener);
    return () => {
      deleteListeners.delete(listener);
    };
  },
  requestDelete(payload: SessionDeleteRequest) {
    if (!payload.sessions.length && payload.mode !== 'worktree') {
      return;
    }
    deleteListeners.forEach((listener) => listener(payload));
  },
  onDirectoryRequest(listener: DirectoryListener) {
    directoryListeners.add(listener);
    return () => {
      directoryListeners.delete(listener);
    };
  },
  requestDirectoryDialog() {
    directoryListeners.forEach((listener) => listener());
  },
  onGitRefreshHint(listener: GitRefreshListener) {
    gitRefreshListeners.add(listener);
    return () => {
      gitRefreshListeners.delete(listener);
    };
  },
  requestGitRefresh(hint: GitRefreshHint, change: GitStatusChange = hint.paths ? 'files' : 'git-action') {
    if (!hint.directory.trim()) {
      return;
    }
    notifyGitStatusInvalidated(hint.directory, undefined, change);
    gitRefreshListeners.forEach((listener) => listener(hint));
  },
  requestGitRefreshForToolTransition(directory: string, previousPart: Part | undefined, nextPart: Part) {
    if (nextPart.type !== 'tool' || !isFinalToolStatus(nextPart.state.status)) {
      return;
    }
    if (previousPart?.type === 'tool' && isFinalToolStatus(previousPart.state.status)) {
      return;
    }
    if (!isGitMutatingTool(nextPart.tool)) {
      return;
    }
    const change = changeOf(nextPart);
    const pending = pendingToolGitRefreshes.get(directory);
    if (pending) {
      if (change === 'git-action') pending.change = change;
      return;
    }
    const refresh = {
      change,
      timer: setTimeout(() => {
        pendingToolGitRefreshes.delete(directory);
        sessionEvents.requestGitRefresh({ directory }, refresh.change);
      }, TOOL_GIT_REFRESH_WINDOW_MS),
    };
    pendingToolGitRefreshes.set(directory, refresh);
  },
  cancelPendingGitRefreshes() {
    for (const { timer } of pendingToolGitRefreshes.values()) {
      clearTimeout(timer);
    }
    pendingToolGitRefreshes.clear();
  },
};

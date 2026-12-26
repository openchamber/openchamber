
export type GitStatusChange = 'files' | 'git-action';
type GitStatusInvalidationListener = (directory: string, runtimeKey: string | undefined, change: GitStatusChange) => void;

const listeners = new Set<GitStatusInvalidationListener>();

export const subscribeGitStatusInvalidations = (
  listener: GitStatusInvalidationListener
): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const notifyGitStatusInvalidated = (directory: string, runtimeKey?: string, change: GitStatusChange = 'git-action'): void => {
  for (const listener of listeners) {
    listener(directory, runtimeKey, change);
  }
};

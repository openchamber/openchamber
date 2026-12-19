import { notifyGitStatusInvalidated } from '../gitStatusInvalidation';

class GitStashAppliedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GitStashAppliedError';
  }
}

export async function completeGitStashRequest<T>(
  request: Promise<Response>,
  directory: string,
  path: string,
  complete: (directory: string, response: Response) => Promise<T>,
  runtimeKey: string,
): Promise<T> {
  try {
    const response = await request;
    if (response.ok) return await complete(directory, response);
    const failure: unknown = await response.json().catch(() => ({ error: response.statusText }));
    if (failure && typeof failure === 'object' && 'error' in failure && typeof failure.error === 'string' && failure.error) {
      throw 'applied' in failure && failure.applied === true
        ? new GitStashAppliedError(failure.error)
        : new Error(failure.error);
    }
    throw new Error(`Failed to ${path}`);
  } catch (error) {
    if (path !== 'stash/drop') notifyGitStatusInvalidated(directory, runtimeKey);
    throw error;
  }
}

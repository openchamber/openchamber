import type { GitHubEnvelope } from './contracts.js';
import type { GitHubResourceModules } from './resources.js';

export const createHostPause = (
  load: () => Promise<Pick<GitHubResourceModules, 'summaries' | 'rateLimit'>>,
  isAnswer: (error: GitHubEnvelope['data']) => boolean,
  rateLimitedAnswer: () => Error,
) => async <Result>(host: string | null | undefined, operation: () => Promise<Result>) => {
  try {
    return await operation();
  } catch (error) {
    if (isAnswer(error)) throw error;
    const { summaries, rateLimit } = await load();
    if (!summaries.isGraphqlRateLimitError(error) && !rateLimit.isGitHubRateLimitError(error)) throw error;
    rateLimit.noteGitHubRateLimit(error, host || 'github.com');
    throw rateLimitedAnswer();
  }
};

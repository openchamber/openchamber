import type { GitStatus } from '@/lib/api/types';

export type StatusReadOutcome = { changed: boolean; failure?: { error: unknown } };

export const answerStatusRead = async (read: Promise<StatusReadOutcome>, throwOnError = false): Promise<boolean> => {
  const { changed, failure } = await read;
  if (failure && throwOnError) throw failure.error;
  return changed;
};

type StatusAnswer = { isGitRepo: boolean | null; repoUnreadable: string | null; status: GitStatus | null };

export const awaitsFirstStatus = ({ isGitRepo, repoUnreadable, status }: StatusAnswer): boolean =>
  status === null && isGitRepo !== false && repoUnreadable === null;

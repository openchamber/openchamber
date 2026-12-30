import { HarnessClientError } from './client';

export const harnessErrorMessage = (cause: unknown): string => {
  if (cause instanceof HarnessClientError) {
    return cause.diagnostic ? `${cause.message}\n${cause.diagnostic}` : cause.message;
  }
  if (cause instanceof Error) return cause.message;
  return String(cause);
};

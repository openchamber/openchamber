// A consumer's @opencode/client is a different copy from the bundled one, so instanceof cannot recognize its errors.
export const isClientError = (error: unknown): error is Error & { readonly reason: string } =>
  error instanceof Error && error.name === 'ClientError' && 'reason' in error && typeof error.reason === 'string';

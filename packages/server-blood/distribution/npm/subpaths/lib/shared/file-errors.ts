export function isMissingFileError(error: unknown): error is { code: 'ENOENT' } {
  if (error === null || (typeof error !== 'object' && typeof error !== 'function')) return false;
  return 'code' in error && error.code === 'ENOENT';
}

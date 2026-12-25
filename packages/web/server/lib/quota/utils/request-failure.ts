export const requestFailureMessage = <Failure>(error: Failure, signal: AbortSignal) => {
  if (error instanceof DOMException && (error.name === 'TimeoutError' || (error.name === 'AbortError' && signal.aborted))) {
    return 'Request timed out';
  }
  if (error instanceof SyntaxError) return 'Invalid response from provider';
  return error instanceof Error ? error.message : 'Request failed';
};

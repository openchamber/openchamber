export function assertOpenCodeApiResponse(response: Pick<Response, 'ok' | 'body' | 'headers'>, operation = 'OpenCode request') {
  if (!response.ok || !response.headers?.get?.('content-type')?.toLowerCase().includes('text/html')) return;
  void response.body?.cancel().catch(() => undefined);
  throw new Error(`${operation} failed: runtime returned HTML instead of an API response`);
}

export async function assertPromptResponse(response: Response, operation = 'prompt') {
  if (response.ok) return assertOpenCodeApiResponse(response, operation);
  const detail = await response.text().catch(() => '');
  throw new Error(`${operation} failed (${response.status})${detail && `: ${detail}`}`);
}

import type { sendBridgeMessage } from './api/bridge';
import { jsonResponse } from './jsonResponse';
import { extractJsonBody } from './requestBodyTransport';

type SendBridgeMessage = typeof sendBridgeMessage;

// external: https://code.visualstudio.com/api/references/vscode-api#FileSystemError The host forwards the code of the error readDirectory threw.
const MISSING_FOLDER = new Map([
  ['FileNotFound', { reason: 'not-found', status: 404 }],
  ['FileNotADirectory', { reason: 'not-directory', status: 400 }],
]);

export async function handleFsBridgeRequest(
  input: RequestInfo | URL,
  url: URL,
  init: RequestInit | undefined,
  method: string,
  send: SendBridgeMessage,
): Promise<Response | null> {
  const { pathname } = url;

  if (pathname.startsWith('/api/fs/list')) {
    const targetPath = url.searchParams.get('path') || '';
    const respectGitignore = url.searchParams.get('respectGitignore') === 'true';
    try {
      return jsonResponse(await send('api:fs:list', { path: targetPath, respectGitignore }));
    } catch (error) {
      if (error instanceof Error && 'code' in error) {
        const missing = MISSING_FOLDER.get(String(error.code));
        if (missing) return jsonResponse({ error: error.message, reason: missing.reason }, missing.status);
      }
      throw error;
    }
  }

  if (pathname.startsWith('/api/fs/mkdir')) {
    const body = await extractJsonBody(input, init, method);
    const data = await send('api:fs:mkdir', { path: body.path });
    return new Response(JSON.stringify(data), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }

  if (method === 'POST' && (pathname === '/api/fs/reverted-folders/remove' || pathname === '/api/fs/reverted-folders/check-restore')) {
    const action = pathname.endsWith('/remove') ? 'api:fs:reverted-folders:remove' : 'api:fs:reverted-folders:check-restore';
    const body = await extractJsonBody(input, init, method);
    try {
      return jsonResponse(await send(action, { ...body, directory: url.searchParams.get('directory') }), 200);
    } catch (error) {
      return jsonResponse({ error: error instanceof Error ? error.message : 'Request failed' }, 500);
    }
  }

  if (pathname.startsWith('/api/fs/home')) {
    const data = await send('api:fs/home');
    return new Response(JSON.stringify(data), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }

  return null;
}

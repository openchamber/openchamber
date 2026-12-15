import type { sendBridgeMessage } from './api/bridge';
import { jsonResponse } from './jsonResponse';
import { extractJsonBody } from './requestBodyTransport';

type SendBridgeMessage = typeof sendBridgeMessage;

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
    const data = await send('api:fs:list', { path: targetPath, respectGitignore });
    return new Response(JSON.stringify(data), { status: 200, headers: { 'Content-Type': 'application/json' } });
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

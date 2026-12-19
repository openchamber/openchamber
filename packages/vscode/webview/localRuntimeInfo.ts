import { jsonResponse } from './jsonResponse';

type RuntimeConfig = { extensionVersion?: string; platform?: string; arch?: string } | undefined;
type UpstreamCapabilities = { capabilities: string[]; pendingCapabilities: string[] };

export const localRuntimeInfoResponse = async (
  pathname: string, method: string, config: RuntimeConfig, readCapabilities: () => Promise<UpstreamCapabilities>,
): Promise<Response | null> => {
  if (method !== 'GET') return null;
  if (pathname === '/api/version') {
    const upstream = await readCapabilities().catch(() => null);
    if (!upstream) return jsonResponse({ error: 'OpenCode capabilities are unavailable' }, 503);
    return jsonResponse({
      status: 'ok', runtime: 'vscode',
      compatibility: { apiVersion: 1, minClientApiVersion: 1, ...upstream },
    });
  }
  if (pathname !== '/api/system/info') return null;
  return jsonResponse({
    openchamberVersion: config?.extensionVersion || 'VS Code Extension',
    runtime: 'vscode', platform: config?.platform || '', arch: config?.arch || '',
  });
};

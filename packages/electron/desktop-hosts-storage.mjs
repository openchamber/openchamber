import { sanitizeRuntimeRequestHeaders } from './runtime-request-headers.mjs';

export const LOCAL_HOST_ID = 'local';

export const normalizeHostUrl = (raw) => {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (!['http:', 'https:'].includes(parsed.protocol)) return null;
    parsed.hash = '';
    return parsed.toString();
  } catch {
    return null;
  }
};

export const sanitizeClientTokenForStorage = (raw) => {
  const token = typeof raw === 'string' ? raw.trim() : '';
  return token.length > 0 ? token : null;
};

export const sanitizeHostRelayForStorage = (value) => {
  if (!value || typeof value !== 'object') return null;
  const relayUrl = typeof value.relayUrl === 'string' ? value.relayUrl.trim() : '';
  const serverId = typeof value.serverId === 'string' ? value.serverId.trim() : '';
  const jwk = value.hostEncPubJwk;
  if (!relayUrl || !serverId || !jwk || typeof jwk !== 'object' || Array.isArray(jwk)) return null;
  if (typeof jwk.kty !== 'string' || typeof jwk.crv !== 'string' || typeof jwk.x !== 'string') return null;
  try {
    const parsed = new URL(relayUrl);
    if (parsed.protocol !== 'ws:' && parsed.protocol !== 'wss:') return null;
  } catch {
    return null;
  }
  return { relayUrl, serverId, hostEncPubJwk: jwk };
};

export const buildStoredHostEntry = (entry) => {
  const id = typeof entry?.id === 'string' ? entry.id.trim() : '';
  if (!id || id === LOCAL_HOST_ID) return null;
  const clientToken = sanitizeClientTokenForStorage(entry?.clientToken);
  const requestHeaders = sanitizeRuntimeRequestHeaders(entry?.requestHeaders);
  const headerFields = Object.keys(requestHeaders).length > 0 ? { requestHeaders } : {};
  const tokenField = clientToken ? { clientToken } : {};
  const labelRaw = typeof entry?.label === 'string' && entry.label.trim() ? entry.label.trim() : '';

  const relay = sanitizeHostRelayForStorage(entry?.relay);
  const relayField = relay ? { relay } : {};
  const directUrl = normalizeHostUrl(entry?.url);
  const learnedApiUrl = normalizeHostUrl(entry?.apiUrl);
  const instanceId = typeof entry?.instanceId === 'string' ? entry.instanceId.trim() : '';
  const proxyBrowserField = entry?.proxyBrowser === true ? { proxyBrowser: true } : {};

  const stored = directUrl
    ? { id, label: labelRaw || directUrl, url: directUrl, apiUrl: learnedApiUrl || directUrl, ...tokenField, ...headerFields, ...relayField, ...proxyBrowserField }
    : relay ? { id, label: labelRaw || `relay://${relay.serverId}`, url: `relay://${relay.serverId}`, ...tokenField, ...headerFields, relay } : null;
  if (!stored) return null;
  if (!directUrl && learnedApiUrl) stored.apiUrl = learnedApiUrl;
  if (instanceId) stored.instanceId = instanceId;
  return stored;
};

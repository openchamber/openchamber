import {
  buildDirectSessionHealthUrl,
  classifyDirectSessionDiscovery,
  classifyDirectSessionIdentity,
  directSessionHostUrl,
  expectedDirectSessionServerId,
  isDirectSessionRedirectRefusal,
  reportedDirectSessionServerId,
} from './direct-session-policy.mjs';

export const readDirectSessionIdentity = async ({
  host,
  sessionFetch,
  discover = false,
  timeoutMs = 10_000,
  schedule = setTimeout,
  cancel = clearTimeout,
}) => {
  const expectedServerId = expectedDirectSessionServerId(host);
  const healthUrl = buildDirectSessionHealthUrl(host);
  const hostOrigin = directSessionHostUrl(host)?.origin ?? '';
  if ((!expectedServerId && !discover) || !healthUrl) return { status: 'identity-unavailable' };
  const controller = new AbortController();
  const timer = schedule(() => controller.abort(), timeoutMs);
  try {
    const response = await sessionFetch(healthUrl, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      credentials: 'include',
      redirect: 'error',
      cache: 'no-store',
      signal: controller.signal,
    });
    const payload = response.ok ? await response.json().catch(() => null) : null;
    if (!expectedServerId) {
      const status = classifyDirectSessionDiscovery({ status: response.status, ok: response.ok, payload });
      if (status !== 'discovered') return { status };
      return { status, serverId: reportedDirectSessionServerId(payload), origin: hostOrigin };
    }
    const status = classifyDirectSessionIdentity({ expectedServerId, status: response.status, ok: response.ok, payload });
    if (status !== 'verified') return { status };
    return { status, serverId: expectedServerId, origin: hostOrigin };
  } catch (error) {
    if (controller.signal.aborted) return { status: 'unavailable' };
    return { status: isDirectSessionRedirectRefusal(error) ? 'not-authenticated' : 'unavailable' };
  } finally {
    cancel(timer);
  }
};

import { randomUUID } from 'node:crypto';

import { z } from 'zod';

const IDENTITY_TIMEOUT_MS = 30_000;
const CHECK_HEADER = 'x-openchamber-identity-check';
const PAIRING_PATH = '/api/client-auth/pairing/redeem';
const healthSchema = z.object({ serverId: z.string().trim().min(1) });

const serverIdOf = (host) => host.serverId || host.relay?.serverId || '';
const httpOrigin = (url) => url.origin.replace(/^ws/, 'http');
const lowerCased = (headers) => new Map(Object.entries(headers ?? {}).map(([name, value]) => [name.toLowerCase(), String(value)]));
const tokenOf = (headers) => /^Bearer\s+(.+)$/i.exec(headers.get('authorization') ?? '')?.[1].trim() ?? '';

const savedAddresses = (host) => [...new Set([host.apiUrl, host.url])]
  .filter((address) => address && URL.canParse(address))
  .map((address) => new URL(address))
  .filter(({ protocol }) => protocol === 'http:' || protocol === 'https:');

const collect = (map, key, value) => {
  const values = map.get(key) ?? new Set();
  values.add(value);
  map.set(key, values);
};

export const createSavedLoginGuard = ({ isReady, getWebRequest, fetchHealth, log = console, timeoutMs = IDENTITY_TIMEOUT_MS }) => {
  const checkMark = randomUUID();
  const machinesByToken = new Map();
  const machinesByOrigin = new Map();
  const gatewayHeaders = new Map();
  const prefixes = new Map();
  const loginOfFrame = new Map();
  const checks = new Map();
  let watched = '';

  const healthUrlFor = (url) => {
    const inside = (prefix) => url.pathname === prefix || url.pathname.startsWith(`${prefix}/`);
    const prefix = [...prefixes.get(httpOrigin(url)) ?? []].filter(inside).sort((a, b) => b.length - a.length)[0] ?? '';
    return `${httpOrigin(url)}${prefix}/health`;
  };

  const readIdentity = async (url, headers, signal) => {
    const response = await fetchHealth(url, { headers: { ...headers, Accept: 'application/json', [CHECK_HEADER]: checkMark }, credentials: 'omit', cache: 'no-store', redirect: 'manual', signal });
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      return '';
    }
    return healthSchema.safeParse(await response.json().catch(() => null)).data?.serverId ?? '';
  };

  const identityAt = (url, gateway) => {
    const key = JSON.stringify([url, gateway]);
    const running = checks.get(key);
    if (running) return running;
    const signal = AbortSignal.timeout(timeoutMs);
    const check = (async () => {
      const named = await readIdentity(url, {}, signal);
      return named || Object.keys(gateway).length === 0 ? named : readIdentity(url, gateway, signal);
    })().catch(() => '').finally(() => checks.delete(key));
    checks.set(key, check);
    return check;
  };

  const savedGateway = (origin, headers) => Object.fromEntries(
    [...headers].filter(([name, value]) => gatewayHeaders.get(origin)?.has(`${name}\n${value}`)),
  );

  const expectedMachines = ({ url, headers, frame }) => {
    const origin = httpOrigin(url);
    const token = tokenOf(headers);
    const frameKey = `${frame ?? ''}|${origin}`;
    if (token) {
      const machines = machinesByToken.get(token) ?? null;
      if (frame) loginOfFrame.set(frameKey, machines);
      return machines;
    }
    const pairsAgain = url.pathname.endsWith(PAIRING_PATH);
    const carriesLogin = headers.has('cookie') || url.searchParams.has('oc_url_token') || (!pairsAgain && Object.keys(savedGateway(origin, headers)).length > 0);
    if (!carriesLogin) return null;
    return loginOfFrame.has(frameKey) ? loginOfFrame.get(frameKey) : machinesByOrigin.get(origin) ?? null;
  };

  const allows = async ({ url: raw, requestHeaders, frame }) => {
    const url = new URL(raw);
    const headers = lowerCased(requestHeaders);
    const machines = expectedMachines({ url, headers, frame });
    if (!machines || machines.has('')) return true;
    const answering = await identityAt(healthUrlFor(url), savedGateway(httpOrigin(url), headers));
    if (machines.has(answering)) return true;
    log.warn(`[machines] kept a saved login: ${answering ? 'a different OpenChamber answers' : 'no OpenChamber answered'} at ${url.host}`);
    return false;
  };

  const onRequest = (details, callback) => {
    const mark = Object.keys(details.requestHeaders).find((name) => name.toLowerCase() === CHECK_HEADER);
    if (mark && details.requestHeaders[mark] === checkMark) {
      const { [mark]: _mark, ...requestHeaders } = details.requestHeaders;
      callback({ requestHeaders });
      return;
    }
    allows({ url: details.url, requestHeaders: details.requestHeaders, frame: details.webContentsId })
      .then((allowed) => callback(allowed ? {} : { cancel: true }), () => callback({ cancel: true }));
  };

  const watch = () => {
    const origins = [...machinesByOrigin].filter(([, machines]) => [...machines].some(Boolean)).map(([origin]) => origin).sort();
    const next = origins.join('\n');
    if (next === watched || !isReady()) return;
    watched = next;
    getWebRequest().onBeforeSendHeaders({ urls: origins.flatMap((origin) => [`${origin}/*`, `${origin.replace(/^http/, 'ws')}/*`]) }, onRequest);
  };

  const remember = (hosts) => {
    const tokens = new Map();
    const origins = new Map();
    for (const host of hosts) {
      const machine = serverIdOf(host);
      if (host.clientToken) collect(tokens, host.clientToken, machine);
      for (const address of savedAddresses(host)) {
        collect(origins, address.origin, machine);
        collect(prefixes, address.origin, address.pathname.replace(/\/+$/, ''));
        for (const [name, value] of lowerCased(host.requestHeaders)) collect(gatewayHeaders, address.origin, `${name}\n${value}`);
      }
    }
    for (const [token, machines] of tokens) machinesByToken.set(token, machines);
    for (const [origin, machines] of origins) machinesByOrigin.set(origin, machines);
    watch();
  };

  return { remember, allows };
};

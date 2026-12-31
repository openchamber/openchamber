import type { ClientHttp2Session, OutgoingHttpHeaders } from 'node:http2';
import { z } from 'zod';
import { binding } from '../../native.js';
import { deviceStore, selectDevices } from '../../push-devices.js';
import { deriveServerId, getOrCreateRelaySigningKeypair, signRelayMessage } from '../relay/signing-key.js';
import { parsePushKey, sealPushContent } from './push-seal.js';
import { createAccountPushDelivery, parseAccountDeviceIds } from './account-push-delivery.js';
import { describeRelayError, normalizePem, postToRelay, trimmedEnv } from './apns-relay-post.js';
import { sessionKeyFor } from './session-key.js';
import { beforePushDeadline } from './push-deadline.js';
import { hasErrorProperties, isString } from './inputs.js';
import type { ApnsPayload, createApnsRuntime as Create } from '../../../contracts/lib/notifications/apns-runtime.js';
import type { JsonValue } from '../../../contracts/lib/notifications/contracts.js';
import type { PushDeadline } from '../../../contracts/lib/notifications/push-deadline.js';
export type * from '../../../contracts/lib/notifications/apns-runtime.js';

type Runtime = ReturnType<typeof Create>;
type Config = NonNullable<Awaited<ReturnType<Runtime['resolveApnsConfig']>>>;
type Environment = NonNullable<Config['environment']>;
type Device = { deviceToken: string; createdAt: number | null; lastSeenAt: number | null; userAgent: string | undefined;
  platform: 'android' | 'ios'; environment: Environment; pushKey: string | undefined; accountDeviceIds: string[] };
type Groups = Map<Environment, string[]>;
const group = binding<(devices: Device[], clear: boolean) => { groups: Groups; sealed: (Device & { pushKey: string })[] }>('account.apnsGroups');
const batches = binding<(tags: string[]) => [string[], string[][]]>('account.apnsClear');
const build = binding<(payload: ApnsPayload, tags?: string[], relay?: boolean, targets?: string[], env?: Environment) =>
  { tokens: string[]; title: string; aps?: JsonValue }>('account.apnsPayload');
const response = binding<(status: number, reason: string) => 'sent' | 'warn' | 'drop'>('account.apnsResult');
const row = z.record(z.string(), z.json());
const storedTime = z.number().nullable().catch(null);
const environment = (value?: string | null) => value === 'sandbox' || value === 'production' ? value : null;
const platformOf = (value?: JsonValue) => value === 'android' ? 'android' : 'ios';
const envOverride = () => environment(trimmedEnv('OPENCHAMBER_APNS_ENVIRONMENT')?.toLowerCase());
const relayUrl = () => trimmedEnv('OPENCHAMBER_PUSH_RELAY_DISABLED') === 'true' ? null :
  trimmedEnv('OPENCHAMBER_PUSH_RELAY_URL') || 'https://api.openchamber.dev/v1/push/send';
const resultSchema = z.object({ results: z.array(z.object({ ok: z.unknown(), drop: z.unknown(), token: z.json().optional() }).nullable().catch(null)) });
function normalize(rows?: JsonValue): Device[] {
  const devices: Device[] = [];
  if (!Array.isArray(rows)) return devices;
  for (const raw of rows) {
    const data = row.safeParse(raw).data;
    if (!data || !isString(data.deviceToken) || !data.deviceToken.trim()) continue;
    const createdAt = storedTime.parse(data.createdAt);
    const lastSeenAt = storedTime.parse(data.lastSeenAt);
    devices.push({ deviceToken: data.deviceToken.trim(), createdAt, lastSeenAt, userAgent: isString(data.userAgent) ? data.userAgent : undefined,
      platform: platformOf(data.platform), environment: data.environment === 'sandbox' ? 'sandbox' : 'production',
      pushKey: parsePushKey(data.pushKey) ?? undefined, accountDeviceIds: parseAccountDeviceIds(data.accountDeviceIds) });
  }
  return devices;
}

export const createApnsRuntime: typeof Create = deps => {
  const { relayKeyStore, crypto, http2, getInvalidSessionKeys = async () => new Set<string>(),
    accountDeviceIdsBySession = async () => new Map<string, string>() } = deps;
  const store = deviceStore(deps, deps.APNS_TOKENS_FILE_PATH, 'deviceToken', normalize);
  const account = createAccountPushDelivery(deps.accountPush);
  const warnings = new Set<string>();
  const warn = (message: string) => { if (!warnings.has(message)) console.warn(message); warnings.add(message); };
  let signing: { generation: number; pair: Awaited<ReturnType<typeof getOrCreateRelaySigningKeypair>> } | undefined;
  let jwt: { keyId: string; token: string; at: number } | undefined;
  async function keys() {
    const generation = relayKeyStore.generation();
    if (signing?.generation === generation) return signing.pair;
    const pair = await getOrCreateRelaySigningKeypair({ relayKeyStore, crypto });
    signing = { generation, pair };
    return pair;
  }
  async function signed(message: (ts: number) => string) {
    const { privateKey, publicJwk: { kty, crv, x, y } } = await keys();
    const ts = Date.now();
    return { publicKeyJwk: { kty, crv, x, y }, ts, sig: signRelayMessage({ crypto }, privateKey, message(ts)) };
  }
  async function registration(token: string, platform?: string) {
    const relay = relayUrl();
    if (!relay) return;
    const action = platform ? 'register-token' : 'unregister-token';
    const label = `[Push relay] ${action}`;
    try {
      const signature = await signed(ts => platform ? `${ts}.${token}.${platform}` : `unregister.${ts}.${token}`);
      const res = await postToRelay(relay.replace(/\/send$/, `/${action}`), JSON.stringify({ token, platform, ...signature }), label);
      if (!platform && res.status === 404) warn('[Push relay] the relay cannot unregister tokens yet; the binding stays until the token dies');
      else if (!res.ok) console.warn(`${label} failed status=${res.status}`);
    } catch (error) { console.warn(`${label} request failed:`, hasErrorProperties(error) ? describeRelayError(error) : String(error)); }
  }
  const removeApnsTokenFromAllSessions: Runtime['removeApnsTokenFromAllSessions'] = async token => { if (token) await store.remove(token); };
  const resolveApnsConfig: Runtime['resolveApnsConfig'] = async () => {
    let keyId = trimmedEnv('OPENCHAMBER_APNS_KEY_ID');
    let teamId = trimmedEnv('OPENCHAMBER_APNS_TEAM_ID');
    let bundleId = trimmedEnv('OPENCHAMBER_APNS_BUNDLE_ID');
    let env = trimmedEnv('OPENCHAMBER_APNS_ENVIRONMENT')?.toLowerCase();
    let p8 = normalizePem(process.env.OPENCHAMBER_APNS_P8 || '');
    const file = trimmedEnv('OPENCHAMBER_APNS_P8_PATH');
    if (!p8 && file) {
      try { p8 = (await deps.fsPromises.readFile(file, 'utf8')).trim(); }
      catch (error) { console.warn('[APNs] Failed to read OPENCHAMBER_APNS_P8_PATH:', hasErrorProperties(error) ? error.message ?? error : error); }
    }
    if (!keyId || !teamId || !p8) {
      try {
        const data = row.safeParse((await deps.readSettingsFromDiskMigrated())?.apnsConfig).data;
        if (data) {
          if (isString(data.keyId)) keyId ||= data.keyId.trim();
          if (isString(data.teamId)) teamId ||= data.teamId.trim();
          if (isString(data.bundleId)) bundleId ||= data.bundleId.trim();
          if (isString(data.environment)) env ||= data.environment.toLowerCase();
          if (isString(data.p8)) p8 ||= normalizePem(data.p8);
        }
      } catch { return null; }
    }
    return keyId && teamId && p8 ? { keyId, teamId, p8, bundleId: bundleId || 'com.openchamber.app', environment: environment(env) } : null;
  };
  const signApnsJwt: Runtime['signApnsJwt'] = ({ keyId, teamId, p8 }) => {
    const header = Buffer.from(JSON.stringify({ alg: 'ES256', kid: keyId })).toString('base64url');
    const claims = Buffer.from(JSON.stringify({ iss: teamId, iat: Math.floor(Date.now() / 1000) })).toString('base64url');
    const input = `${header}.${claims}`;
    const signature = crypto.sign('sha256', Buffer.from(input), { key: p8, dsaEncoding: 'ieee-p1363' });
    return `${input}.${signature.toString('base64url')}`;
  };
  async function devices(invalid: Set<string>, delivered?: Set<string>) {
    const rows = await store.read();
    const bySession = delivered?.size ? await accountDeviceIdsBySession() : undefined;
    return selectDevices(Object.entries(rows).map(([id, entries]) => [id, normalize(entries)]), 'deviceToken', invalid,
      delivered?.size ? delivered : undefined, bySession);
  }
  async function relay(url: string, tokens: string[], env: Environment, payload: ApnsPayload, tags?: string[], deadline: PushDeadline = {}) {
    const body = build(payload, tags, true, tokens, envOverride() ?? env);
    const signature = await signed(ts => `${ts}.${[...body.tokens].sort().join(',')}.${tags ? `clear.${tags.join(',')}` : body.title}`);
    const label = tags ? '[APNs relay] clear' : '[APNs relay]';
    if (!tags && !beforePushDeadline(deadline)) return false;
    try {
      const res = await postToRelay(tags ? url.replace(/\/send$/, '/clear') : url, JSON.stringify({ ...body, ...signature }), label, deadline);
      if (tags && res.status === 404) {
        warn('[APNs relay] the relay cannot clear notifications yet; phones drop them with the next push');
        return false;
      }
      if (!res.ok) { console.warn(`[APNs relay] ${tags ? 'clear' : 'send'} failed status=${res.status}`); return false; }
      const results = resultSchema.safeParse(await res.json().catch(() => null)).data?.results ?? [];
      for (const entry of results) {
        if (entry?.drop === true && (tags ? entry.token : isString(entry.token))) await removeApnsTokenFromAllSessions(entry.token);
      }
      return results.some(entry => entry?.ok === true);
    } catch (error) {
      console.warn(`${label} request failed:`, hasErrorProperties(error) ? describeRelayError(error) : String(error));
      return false;
    }
  }
  function send(client: ClientHttp2Session, target: string, body: string, headers: OutgoingHttpHeaders) {
    return new Promise<boolean>((resolve, reject) => {
      let request;
      try { request = client.request({ ':method': 'POST', ':path': `/3/device/${target}`, ...headers }); }
      catch (error) {
        console.warn('[APNs] request open failed:', hasErrorProperties(error) ? error.message ?? error : error);
        resolve(false);
        return;
      }
      let status = 0;
      let data = '';
      request.on('response', head => { status = Number(head[':status']) || 0; });
      request.setEncoding('utf8');
      request.on('data', chunk => { data += chunk; });
      request.on('error', error => { console.warn('[APNs] request error:', error.message ?? error); resolve(false); });
      request.on('end', () => {
        let reason = '';
        try { reason = z.object({ reason: z.string() }).safeParse(JSON.parse(data)).data?.reason ?? ''; } catch { reason = ''; }
        const action = response(status, reason);
        if (action === 'drop') void removeApnsTokenFromAllSessions(target).then(() => resolve(false), reject);
        else {
          if (action === 'warn') console.warn(`[APNs] push failed status=${status} reason=${reason || 'unknown'}`);
          resolve(action === 'sent');
        }
      });
      request.end(body);
    });
  }
  async function direct(groups: Groups, payload: ApnsPayload, tags?: string[], deadline: PushDeadline = {}) {
    const body = JSON.stringify({ ...build(payload, tags), ...payload.data });
    const config = await resolveApnsConfig();
    if (!config) {
      warn('[APNs] Relay disabled and no direct config; set OPENCHAMBER_APNS_KEY_ID / OPENCHAMBER_APNS_TEAM_ID / OPENCHAMBER_APNS_P8 for direct send.');
      return false;
    }
    const at = Date.now();
    if (!jwt || jwt.keyId !== config.keyId || at - jwt.at >= 3000000) jwt = { at, keyId: config.keyId, token: signApnsJwt(config) };
    const headers: OutgoingHttpHeaders = { authorization: `bearer ${jwt.token}`, 'apns-topic': config.bundleId,
      'apns-push-type': tags ? 'background' : 'alert', 'apns-priority': tags ? '5' : '10' };
    if (payload.tag) headers['apns-collapse-id'] = payload.tag.slice(0, 64);
    let sent = false;
    for (const [env, tokens] of groups) {
      if (!beforePushDeadline(deadline)) break;
      let client;
      try { client = http2.connect((config.environment ?? env) === 'sandbox' ? 'https://api.sandbox.push.apple.com' : 'https://api.push.apple.com'); }
      catch (error) { console.warn('[APNs] connect failed:', hasErrorProperties(error) ? error.message ?? error : error); continue; }
      const failed = Promise.withResolvers<boolean[]>();
      client.on('error', error => { console.warn('[APNs] session error:', error.message ?? error); failed.resolve([]); });
      try {
        const results = await Promise.race([Promise.all(tokens.map(token => send(client, token, body, headers))), failed.promise]);
        sent ||= results.includes(true);
      } finally {
        try { client.close(); } catch (error) { void error; }
      }
    }
    return sent;
  }
  return {
    async addOrUpdateApnsToken(session, value, userAgent, platform, env, pushKey, ids) {
      if (!session || !value.trim()) return;
      const deviceToken = value.trim();
      const now = Date.now();
      await store.add(sessionKeyFor(session), deviceToken, { deviceToken, createdAt: now, lastSeenAt: now,
        userAgent: userAgent || undefined, platform: platformOf(platform), environment: env === 'sandbox' ? env : 'production',
        pushKey: parsePushKey(pushKey) ?? undefined, accountDeviceIds: parseAccountDeviceIds(ids) });
      await registration(deviceToken, platformOf(platform));
    },
    async removeApnsToken(session, token) {
      if (session && token && await store.remove(token, sessionKeyFor(session))) await registration(token);
    },
    removeApnsTokenFromAllSessions, removeApnsDevicesOfSessions: store.removeDevices,
    async sendApnsToAllUiSessions({ sealed: content, ...payload } = {}, deadline = {}) {
      const message = content ?? { title: payload.title, body: payload.body };
      const invalid = await getInvalidSessionKeys();
      const targets = await account.targets();
      const id = payload.data?.sessionId;
      const delivered = targets ? await account.send(targets, isString(id) ? { ...message, sessionId: id } : message, payload) : new Set<string>();
      const rows = await devices(invalid, delivered);
      if (!rows.length) return delivered.size > 0;
      const serverId = await keys().then(pair => deriveServerId({ crypto }, pair.publicJwk)).catch(() => null);
      const routed = serverId ? { ...payload, data: { ...payload.data, serverId } } : payload;
      const encrypted = (key: string) => ({ ...routed, body: '', data: { ...routed.data, enc: sealPushContent(key, message) } });
      const { groups, sealed } = group(rows, false);
      const url = relayUrl();
      if (url) {
        const results = await Promise.all([
          ...Array.from(groups, ([env, tokens]) => relay(url, tokens, env, routed, undefined, deadline)),
          ...sealed.map(row => relay(url, [row.deviceToken], row.environment, encrypted(row.pushKey), undefined, deadline)),
        ]);
        return results.includes(true) || delivered.size > 0;
      }
      let sent = await direct(groups, routed, undefined, deadline);
      for (const row of sealed) {
        const result = await direct(new Map([[row.environment, [row.deviceToken]]]), encrypted(row.pushKey), undefined, deadline);
        sent ||= result;
      }
      return sent || delivered.size > 0;
    },
    async clearApnsNotifications({ tags, badge } = {}) {
      const [valid, chunks] = batches(Array.isArray(tags) ? tags : []);
      if (!valid.length) return;
      const targets = await account.targets();
      const rows = await devices(await getInvalidSessionKeys());
      async function clear() {
        if (!rows.length) return;
        const { groups } = group(rows, true);
        const url = relayUrl();
        for (const chunk of chunks) {
          if (url) await Promise.all(Array.from(groups, ([env, tokens]) => relay(url, tokens, env, { badge }, chunk)));
          else await direct(groups, { badge }, chunk);
        }
      }
      await Promise.all([targets && account.clear(targets, valid, badge), clear()]);
    },
    resolveApnsConfig, signApnsJwt,
  };
};

import type { Group, Json } from '../model.ts';
import { frames, roles } from '../fixtures.ts';

const lib = 'packages/web/server/lib';
const frameCore = `${lib}/server-frame/core-routes.ts`;
const uiAuth = `${lib}/ui-auth/ui-auth.ts`;
const passkeys = `${lib}/ui-auth/ui-passkeys.ts`;
const accountBrowser = `${lib}/ui-auth/account-browser.ts`;
const accountLogin = `${lib}/ui-auth/account-login.ts`;
const clientAuth = `${lib}/client-auth`;

const near = (value: unknown) => typeof value === 'string' && Number.isFinite(Date.parse(value)) && Math.abs(Date.parse(value) - Date.now()) < 86_400_000;
const maskDate = <T>(value: T): T | '<now iso>' => near(value) ? '<now iso>' : value;
const maskHash = (value: unknown) => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value) ? '<hash>' : value;
const maskId = (value: unknown) => typeof value === 'string' && /^[0-9a-f]{24}$/.test(value) ? '<client id>' : typeof value === 'string' && /^pair_[0-9a-f]{24}$/.test(value) ? '<pairing id>' : value;

const ids = { id: ['client-paired-1', 'client-hub-1', 'client-revoked-1', 'missing'] };
const pairingIds = { id: ['pair_inventedpending', 'pair_inventedexpired', 'pair_inventedcancelled', 'missing'] };
const passkeyIds = { id: ['pk_invented01', 'missing'] };

export const signin: Group = {
  name: 'signin',
  sources: [`${lib}/ui-auth`, `${lib}/client-auth`, `${lib}/server-frame`, `${lib}/node-self`, `${lib}/security`, `${lib}/tunnels`, `${lib}/self-update`, `${lib}/desktop-host`],
  // Every file the group reads or writes. Invented values only; seeded by stand.ts before start.
  state: ['jwt-secret', 'ui-passkeys.json', 'remote-clients.json', 'client-pairing-sessions.json', 'relay-identity.json',
    'settings.json', 'cloudflare-managed-remote-tunnels.json', 'dispatch-outbox.json', 'satellites.json'],
  auths: [...roles],
  frames: [...frames],
  view(file, content) {
    if (file === 'jwt-secret') return '<secret>';
    if (file === 'remote-clients.json' && content && typeof content === 'object' && !Array.isArray(content)) {
      const rows = (content as { clients?: unknown }).clients;
      if (Array.isArray(rows)) return { ...content, clients: rows.map((row) => {
        if (!row || typeof row !== 'object' || Array.isArray(row)) return row;
        const item = row as Record<string, Json>;
        return { ...item, id: maskId(item.id) as Json, tokenHash: maskHash(item.tokenHash) as Json,
          pairingId: typeof item.pairingId === 'string' ? maskId(item.pairingId) as Json : item.pairingId,
          dedupeKey: typeof item.dedupeKey === 'string' ? item.dedupeKey.replaceAll(/pair_[0-9a-f]{24}/g, '<pairing id>') as Json : item.dedupeKey,
          createdAt: maskDate(item.createdAt) as Json, lastUsedAt: maskDate(item.lastUsedAt) as Json,
          revokedAt: maskDate(item.revokedAt) as Json, expiresAt: maskDate(item.expiresAt) as Json };
      }) };
      return content;
    }
    if (file === 'ui-passkeys.json' && content && typeof content === 'object' && !Array.isArray(content)) {
      // A passkey added a moment ago has no customLabel, and the next read gives it null. Both mean no name.
      const rows = (content as { passkeys?: unknown }).passkeys;
      const passkeyRows = Array.isArray(rows) ? { passkeys: rows.map((row) => (row && typeof row === 'object' ? { customLabel: null, ...row } : row)) } : {};
      return { ...content, ...passkeyRows, userID: '<passkey user>', passwordBinding: '<binding>' };
    }
    if (file === 'client-pairing-sessions.json' && content && typeof content === 'object' && !Array.isArray(content)) {
      const rows = (content as { sessions?: unknown }).sessions;
      if (Array.isArray(rows)) return { ...content, sessions: rows.map((row) => {
        if (!row || typeof row !== 'object' || Array.isArray(row)) return row;
        const item = row as Record<string, Json>;
        return { ...item, id: maskId(item.id) as Json, secretHash: maskHash(item.secretHash) as Json,
          fingerprint: typeof item.fingerprint === 'string' && /^[0-9A-F]{4}-[0-9A-F]{4}$/.test(item.fingerprint) ? '<fingerprint>' : item.fingerprint,
          clientId: typeof item.clientId === 'string' ? maskId(item.clientId) as Json : item.clientId,
          createdAt: maskDate(item.createdAt) as Json, expiresAt: maskDate(item.expiresAt) as Json,
          usedAt: maskDate(item.usedAt) as Json, cancelledAt: maskDate(item.cancelledAt) as Json };
      }) };
      return content;
    }
    return content;
  },
  routes: [
    { method: 'POST', path: '/api/auth/reset', code: [`${frameCore}@handler`] },
    { method: 'POST', path: '/api/client-auth/account-grant/redeem', code: [`${clientAuth}/account-grant-routes.ts@handler`] },
    { method: 'DELETE', path: '/api/client-auth/clients', code: [`${frameCore}@handler`] },
    { method: 'GET', path: '/api/client-auth/clients', code: [`${frameCore}@handler`] },
    { method: 'POST', path: '/api/client-auth/clients', code: [`${frameCore}@handler`] },
    { method: 'DELETE', path: '/api/client-auth/clients/{id}', params: ids, code: [`${frameCore}@handler`] },
    { method: 'PATCH', path: '/api/client-auth/clients/{id}', params: ids, code: [`${clientAuth}/agents-off-route.ts@handler`] },
    { method: 'POST', path: '/api/client-auth/clients/hub-exchange', code: [`${clientAuth}/hub-exchange-route.ts@handler`] },
    { method: 'GET', path: '/api/client-auth/connection/candidates', code: [`${frameCore}@handler`] },
    { method: 'POST', path: '/api/client-auth/pairing/redeem', code: [`${clientAuth}/pairing-redemption-route.ts@handler`] },
    { method: 'GET', path: '/api/client-auth/pairing/sessions', code: [`${frameCore}@handler`] },
    { method: 'POST', path: '/api/client-auth/pairing/sessions', code: [`${frameCore}@handler`] },
    { method: 'DELETE', path: '/api/client-auth/pairing/sessions/{id}', params: pairingIds, code: [`${frameCore}@handler`] },
    { method: 'GET', path: '/api/client-auth/pairing/transports', code: [`${frameCore}@handler`] },
    { method: 'POST', path: '/api/config/reload', code: [`${frameCore}@handler`] },
    { method: 'GET', path: '/api/desktop/work', code: [`${lib}/desktop-host/work.ts@handler`] },
    { method: 'GET', path: '/api/diagnostics/local-files', code: [`${frameCore}@handler`] },
    { method: 'GET', path: '/api/diagnostics/opencode-load', code: [`${frameCore}@handler`] },
    { method: 'GET', path: '/api/openchamber/enterprise-policy', code: [`${lib}/self-update/openchamber-routes.ts@handler`] },
    { method: 'GET', path: '/api/openchamber/models-metadata', code: [`${lib}/self-update/openchamber-routes.ts@handler`] },
    { method: 'PUT', path: '/api/openchamber/node/icon', body: 'schema', code: [`${lib}/node-self/routes.ts@handler`] },
    { method: 'GET', path: '/api/openchamber/node/outbox', query: { after: ['', 'msg_invented1234', 'bad'] }, code: [`${lib}/node-self/routes.ts@handler`] },
    { method: 'POST', path: '/api/openchamber/node/outbox/ack', body: 'schema', code: [`${lib}/node-self/routes.ts@handler`] },
    { method: 'GET', path: '/api/openchamber/node/projects', code: [`${lib}/node-self/routes.ts@handler`] },
    { method: 'POST', path: '/api/openchamber/node/projects/files', body: 'schema', code: [`${lib}/node-self/satellite-routes.ts@handler`] },
    { method: 'POST', path: '/api/openchamber/node/projects/files/copy', body: 'schema', code: [`${lib}/node-self/satellite-routes.ts@handler`] },
    { method: 'GET', path: '/api/openchamber/node/projects/files/key', code: [`${lib}/node-self/satellite-routes.ts@handler`] },
    { method: 'POST', path: '/api/openchamber/node/projects/files/sealed-copy', body: 'schema', code: [`${lib}/node-self/satellite-routes.ts@handler`] },
    { method: 'PUT', path: '/api/openchamber/node/satellite/projects', body: 'schema', code: [`${lib}/node-self/satellite-routes.ts@handler`] },
    { method: 'PUT', path: '/api/openchamber/node/slots', body: 'schema', code: [`${lib}/node-self/routes.ts@handler`] },
    { method: 'GET', path: '/api/openchamber/node/status', code: [`${lib}/node-self/routes.ts@handler`] },
    { method: 'POST', path: '/api/openchamber/node/workflow-agent', body: 'schema', code: [`${lib}/node-self/workflow-agents.ts`] },
    { method: 'GET', path: '/api/openchamber/realtime-proxy/sse', code: [`${lib}/realtime-proxy.ts`] },
    { method: 'GET', path: '/api/openchamber/release-notes', query: { version: ['', '1.0.0', 'bad'], since: ['0.9.0', 'bad'] }, code: [`${lib}/self-update/openchamber-routes.ts@handler`] },
    { method: 'GET', path: '/api/openchamber/space-task-title', code: ['packages/web/server/runtime.ts'] },
    { method: 'GET', path: '/api/openchamber/tunnel/check', query: { provider: ['', 'cloudflare', 'bogus'] }, code: [`${lib}/tunnels/routes.ts`] },
    { method: 'GET', path: '/api/openchamber/tunnel/doctor', query: { provider: ['', 'cloudflare', 'bogus'], mode: ['', 'quick', 'bad'] }, code: [`${lib}/tunnels/routes.ts`] },
    { method: 'POST', path: '/api/openchamber/tunnel/doctor', body: 'schema', query: { provider: ['', 'cloudflare', 'bogus'], mode: ['', 'quick', 'bad'] }, code: [`${lib}/tunnels/routes.ts`] },
    { method: 'PUT', path: '/api/openchamber/tunnel/managed-remote-token', body: 'schema', code: [`${lib}/tunnels/routes.ts`] },
    { method: 'GET', path: '/api/openchamber/tunnel/providers', code: [`${lib}/tunnels/routes.ts`] },
    { method: 'POST', path: '/api/openchamber/tunnel/start', code: [`${lib}/tunnels/routes.ts`] },
    { method: 'GET', path: '/api/openchamber/tunnel/status', code: [`${lib}/tunnels/routes.ts`] },
    { method: 'POST', path: '/api/openchamber/tunnel/stop', code: [`${lib}/tunnels/routes.ts`] },
    { method: 'GET', path: '/api/openchamber/update-check', query: { appType: ['', 'web'], updateStatus: ['', 'true'], reportUsage: ['', 'false'] }, code: [`${lib}/self-update/openchamber-routes.ts@handler`] },
    { method: 'POST', path: '/api/openchamber/update-install', code: [`${lib}/self-update/openchamber-routes.ts@handler`] },
    { method: 'GET', path: '/api/openchamber/update-shells', code: [`${lib}/self-update/openchamber-routes.ts`] },
    { method: 'GET', path: '/api/passkeys', code: [`${frameCore}@handler`] },
    { method: 'DELETE', path: '/api/passkeys/{id}', params: passkeyIds, code: [`${frameCore}@handler`] },
    { method: 'PATCH', path: '/api/passkeys/{id}', params: passkeyIds, code: [`${frameCore}@handler`] },
    { method: 'POST', path: '/api/session', body: 'schema', code: [`${lib}/node-self/satellite-routes.ts@handler`] },
    { method: 'GET', path: '/api/system/free-port', code: [`${lib}/server-frame/free-port-route.ts@handler`] },
    { method: 'GET', path: '/api/system/info', code: [`${frameCore}@handler`] },
    { method: 'POST', path: '/api/system/probe-url', body: 'schema', code: [`${frameCore}@handler`] },
    { method: 'POST', path: '/api/system/shutdown', code: [`${frameCore}@handler`] },
    { method: 'GET', path: '/api/version', code: [`${frameCore}@handler`] },
    { method: 'GET', path: '/api/zen/models', code: [`${lib}/self-update/openchamber-routes.ts@handler`] },
    { method: 'DELETE', path: '/auth/account/browser', code: [`${accountBrowser}@handler`] },
    { method: 'GET', path: '/auth/account/browser', code: [`${accountBrowser}@handler`] },
    { method: 'POST', path: '/auth/account/browser/enrolment', body: 'schema', code: [`${accountBrowser}@handler`] },
    { method: 'POST', path: '/auth/account/browser/enrolment/reveal', body: 'schema', code: [`${accountBrowser}@handler`] },
    { method: 'POST', path: '/auth/account/browser/keys', body: 'schema', code: [`${accountBrowser}@handler`] },
    { method: 'POST', path: '/auth/account/browser/prove', body: 'schema', code: [`${accountBrowser}@handler`] },
    { method: 'GET', path: '/auth/account/callback', query: { state: ['', 'bad'], code: ['', 'bad'] }, code: [`${accountLogin}@handler`] },
    { method: 'GET', path: '/auth/account/start', query: { return: ['/', '//evil.example', ''], browser: ['', 'bad'] }, code: [`${accountLogin}@handler`] },
    { method: 'POST', path: '/auth/passkey/authenticate/options', body: 'schema', code: [`${frameCore}@handler`] },
    { method: 'POST', path: '/auth/passkey/authenticate/verify', code: [`${frameCore}@handler`] },
    { method: 'POST', path: '/auth/passkey/register/options', body: 'schema', code: [`${frameCore}@handler`] },
    { method: 'POST', path: '/auth/passkey/register/verify', code: [`${frameCore}@handler`] },
    { method: 'GET', path: '/auth/passkey/status', code: [`${frameCore}@handler`] },
    { method: 'GET', path: '/auth/session', code: [`${frameCore}@handler`] },
    { method: 'POST', path: '/auth/session', code: [`${frameCore}@handler`] },
    { method: 'POST', path: '/auth/url-token', code: [`${uiAuth}@handler`] },
    { method: 'GET', path: '/connect', query: { t: ['', 'invented-connect-token', 'bad'] }, code: [`${frameCore}@handler`] },
    { method: 'GET', path: '/health', code: [`${lib}/server-frame/health-route.ts@handler`] },
    { method: 'GET', path: '/robots.txt', code: ['packages/web/server/runtime.ts'] },

    // The frame around the API itself.
    { method: 'GET', path: '/', code: [`${lib}/server-frame/static-routes-runtime.ts`] },
    { method: 'GET', path: '/index.html', code: [`${lib}/server-frame/static-routes-runtime.ts`] },
    { method: 'GET', path: '/some/page', code: [`${lib}/server-frame/static-routes-runtime.ts`] },
    { method: 'GET', path: '/assets/none.js', code: [`${lib}/server-frame/static-routes-runtime.ts`] },
    { method: 'GET', path: '/api/unknown-address', code: [] },
  ],
};

// The same addresses while the server has no password: the host guard and the open session take the stage.
// Host frames come first because they are what this mode changes for every address.
const hostFrames = frames.filter((frame) => frame === 'plain' || frame.startsWith('host '));
const otherFrames = frames.filter((frame) => !hostFrames.includes(frame));
export const signinOpen: Group = {
  ...signin,
  name: 'signin-open',
  frames: [...hostFrames, ...otherFrames],
};

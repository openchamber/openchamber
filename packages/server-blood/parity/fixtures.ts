// Invented values shared by every server of a parity stand. None of them is a real credential:
// tokens are repeated letters, keys are a throwaway test pair, and every state file is recorded.
import { createHash, createHmac } from 'node:crypto';
import { chmodSync } from 'node:fs';
import path from 'node:path';

export const JWT_SECRET = 'c0ffee00'.repeat(8);
export const PASSWORD = 'invented-parity-password-01';
const WRONG_JWT_SECRET = 'deadbeef'.repeat(8);

const randomToken = (letter: string) => `oc_client_${letter.repeat(43)}`;
export const tokens = {
  paired: randomToken('a'),
  hub: randomToken('b'),
  revoked: randomToken('c'),
  expired: randomToken('d'),
  unknown: randomToken('e'),
} as const;

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

export const PAIRING = {
  pendingId: 'pair_inventedpending',
  pendingSecret: 'invented-pairing-secret-pending-01',
  expiredId: 'pair_inventedexpired',
  expiredSecret: 'invented-pairing-secret-expired-02',
  cancelledId: 'pair_inventedcancelled',
  cancelledSecret: 'invented-pairing-secret-cancelled-03',
  usedId: 'pair_inventedused',
  usedSecret: 'invented-pairing-secret-used-04',
} as const;

export const HUB_SERVER_ID = 'inventedhubserver01';
// Derived from the invented signing key above, the same way old and Blood name a machine.
export const SERVER_ID = createHash('sha256').update(JSON.stringify({ crv: 'P-256', kty: 'EC', x: 'WHzECVnWnduoUcpYdM3iHpHXr8tVBgc-zT2GeElw1Xo', y: '82wgZUfDX5V3MvnRuSYr97J1H5NkNSTPyIoUYyo96GA' })).digest('base64url');

export const TUNNEL_HOST = 'invented-parity.trycloudflare.com';

export const PASSKEY_ID = 'pk_invented01';

export const IDENTITY = {
  signingKey: {
    privateJwk: {
      kty: 'EC',
      x: 'WHzECVnWnduoUcpYdM3iHpHXr8tVBgc-zT2GeElw1Xo',
      y: '82wgZUfDX5V3MvnRuSYr97J1H5NkNSTPyIoUYyo96GA',
      crv: 'P-256',
      d: 'MNQzWNZffp5qQ59YGFCcdDFNjyR_bLs9mdE4-10LUeY',
    },
    publicJwk: {
      kty: 'EC',
      x: 'WHzECVnWnduoUcpYdM3iHpHXr8tVBgc-zT2GeElw1Xo',
      y: '82wgZUfDX5V3MvnRuSYr97J1H5NkNSTPyIoUYyo96GA',
      crv: 'P-256',
    },
  },
  encryptionKey: {
    privateJwk: {
      kty: 'EC',
      x: 'ghfMgYZNxuJgEDThXJjtPK_QW5NDZHocSNMvIwj6-h0',
      y: 'qEbxuabh0IZqNmvZqLM28nK3Ve9w9I9WG-kzRK94PgQ',
      crv: 'P-256',
      d: 'v43THDUskrtiJ8MUIUwW1KbBBw07LjKLNoSTTqU9T_k',
    },
    publicJwk: {
      kty: 'EC',
      x: 'ghfMgYZNxuJgEDThXJjtPK_QW5NDZHocSNMvIwj6-h0',
      y: 'qEbxuabh0IZqNmvZqLM28nK3Ve9w9I9WG-kzRK94PgQ',
      crv: 'P-256',
    },
  },
};

export const passwordBinding = (password: string) =>
  createHmac('sha256', JWT_SECRET).update(password.normalize().trim()).digest('hex');

const client = (overrides: Record<string, unknown>) => ({
  id: '', label: 'Remote client', tokenHash: '', createdAt: '2024-01-01T00:00:00.000Z', lastUsedAt: null,
  revokedAt: null, expiresAt: null, clientKind: null, dedupeKey: null, issuedBy: null, denyAccountAccess: false,
  denyAccountAccessScope: null, denyHubAccess: false, agentsOff: false, usesRelay: false, localOnly: false, lastTransport: null,
  authMethod: null, pairingId: null, deviceName: null, devicePlatform: null, deviceModel: null, appVersion: null,
  accountId: null, accountDeviceId: null, accountDeviceKind: null, proofDeviceId: null, ...overrides,
});

const session = (id: string, secret: string, overrides: Record<string, unknown>) => ({
  id, secretHash: sha256(secret), createdAt: '2024-01-01T00:00:00.000Z', expiresAt: '2099-01-01T00:00:00.000Z',
  usedAt: null, cancelledAt: null, clientId: null, label: 'Invented pairing', clientName: null,
  fingerprint: 'ABCD-1234', allowedClientKinds: ['mobile', 'desktop'], createdByClientId: null, usesRelay: false, localOnly: false,
  ...overrides,
});

// Files that hold the state of this group, seeded before every server starts.
export function seedFiles(password: string): Record<string, string> {
  const clients = {
    version: 1,
    clients: [
      client({ id: 'client-paired-1', label: 'Invented phone', tokenHash: sha256(tokens.paired), expiresAt: '2099-01-01T00:00:00.000Z',
        clientKind: 'mobile', authMethod: 'pairing', pairingId: PAIRING.pendingId, deviceName: 'Invented phone', devicePlatform: 'android', appVersion: '1.0.0' }),
      client({ id: 'client-hub-1', label: 'Invented hub machine', tokenHash: sha256(tokens.hub), clientKind: 'hub',
        dedupeKey: `hub:${HUB_SERVER_ID}`, authMethod: 'pairing', pairingId: PAIRING.pendingId, deviceName: 'Invented machine', devicePlatform: 'linux' }),
      client({ id: 'client-revoked-1', label: 'Invented removed device', tokenHash: sha256(tokens.revoked), expiresAt: '2099-01-01T00:00:00.000Z',
        revokedAt: '2024-06-01T00:00:00.000Z', clientKind: 'desktop', authMethod: 'pairing', pairingId: PAIRING.usedId, deviceName: 'Invented laptop' }),
      client({ id: 'client-expired-1', label: 'Invented old device', tokenHash: sha256(tokens.expired), expiresAt: '2020-01-01T00:00:00.000Z',
        clientKind: 'mobile', authMethod: 'pairing', pairingId: PAIRING.usedId, deviceName: 'Invented old phone' }),
    ],
  };
  const pairing = {
    version: 1,
    sessions: [
      session(PAIRING.pendingId, PAIRING.pendingSecret, { label: 'Invented pending', clientName: 'Invented phone' }),
      session(PAIRING.expiredId, PAIRING.expiredSecret, { expiresAt: '2020-01-01T00:00:00.000Z', label: 'Invented expired' }),
      session(PAIRING.cancelledId, PAIRING.cancelledSecret, { cancelledAt: '2024-02-01T00:00:00.000Z', label: 'Invented cancelled' }),
      session(PAIRING.usedId, PAIRING.usedSecret, { usedAt: '2024-03-01T00:00:00.000Z', clientId: 'client-revoked-1', label: 'Invented used' }),
    ],
  };
  const passkeys = {
    version: 1,
    userID: 'A'.repeat(43),
    passwordBinding: passwordBinding(password),
    passkeys: [{
      id: PASSKEY_ID, publicKey: 'B'.repeat(88), rpID: '127.0.0.1', counter: 0, transports: ['internal'],
      deviceType: 'singleDevice', backedUp: false, createdAt: 1700000000000, lastUsedAt: null,
      label: 'Invented passkey', customLabel: null, accountId: null, accessEpoch: null,
    }],
  };
  return {
    'jwt-secret': JWT_SECRET,
    'ui-passkeys.json': JSON.stringify(passkeys, null, 2),
    'remote-clients.json': JSON.stringify(clients, null, 2),
    'client-pairing-sessions.json': JSON.stringify(pairing, null, 2),
    'relay-identity.json': JSON.stringify(IDENTITY, null, 2),
    'cloudflare-managed-remote-tunnels.json': JSON.stringify({ version: 1, tunnels: [] }, null, 2),
    'dispatch-outbox.json': JSON.stringify({ version: 1, entries: [] }, null, 2),
    'satellites.json': JSON.stringify({ version: 1, hubs: {}, clones: {} }, null, 2),
  };
}

// Every caller role of the model, the five original ones first.
export const roles = ['owner', 'none', 'wrong cookie', 'foreign origin', 'no origin',
  'paired bearer', 'hub bearer', 'revoked bearer', 'expired bearer', 'unknown bearer', 'expired cookie', 'forged cookie', 'bearer and cookie'];

// Roles that carry credentials the server accepts (or that open a new session).
export const strongRoles = new Set(['owner', 'paired bearer', 'hub bearer', 'bearer and cookie']);

function base64url(value: string) {
  return Buffer.from(value, 'utf8').toString('base64url');
}

export function signJwt(payload: Record<string, number | string>, secret = JWT_SECRET) {
  const header = base64url(JSON.stringify({ alg: 'HS256' }));
  const body = base64url(JSON.stringify(payload));
  const signature = createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${signature}`;
}

export function sessionToken(kind: 'expired' | 'forged') {
  const now = Math.floor(Date.now() / 1000);
  if (kind === 'expired') return signJwt({ type: 'ui-session', iat: now - 7200, exp: now - 3600 });
  return signJwt({ type: 'ui-session', iat: now, exp: now + 3600 }, WRONG_JWT_SECRET);
}

// One oddity of the frame around a request at a time.
export const frames = [
  'plain',
  'host chamber.example.test',
  'host chamber.example.test:8443',
  'host box',
  'host box.local',
  'host [::1]:port',
  'host 192.0.2.7:port',
  'host empty',
  'host malformed',
  'xfh https matching origin',
  'xfh https other origin',
  'xff loopback',
  'xff public',
  'forwarded',
  'cf-connecting-ip',
  'x-real-ip',
  'origin own',
  'origin foreign',
  'origin null',
  'origin openchamber-ui',
  'origin capacitor',
  'origin https localhost',
  'cors preflight foreign',
  'cors preflight own',
] as const;

export type Frame = (typeof frames)[number];

export function frameOf(name: Frame, serverUrl: string): { host?: string; headers: Record<string, string>; method?: string; originSet?: boolean } {
  const url = new URL(serverUrl);
  const ownHost = url.host;
  const port = url.port;
  switch (name) {
    case 'plain': return { host: ownHost, headers: {} };
    case 'host chamber.example.test': return { host: 'chamber.example.test', headers: {} };
    case 'host chamber.example.test:8443': return { host: 'chamber.example.test:8443', headers: {} };
    case 'host box': return { host: 'box', headers: {} };
    case 'host box.local': return { host: 'box.local', headers: {} };
    case 'host [::1]:port': return { host: `[::1]:${port}`, headers: {} };
    case 'host 192.0.2.7:port': return { host: `192.0.2.7:${port}`, headers: {} };
    case 'host empty': return { host: '', headers: {} };
    case 'host malformed': return { host: 'odd_host..example:81', headers: {} };
    case 'xfh https matching origin':
      return { host: ownHost, headers: { 'x-forwarded-host': 'chamber.example.test', 'x-forwarded-proto': 'https', origin: 'https://chamber.example.test', 'sec-fetch-site': 'same-origin' }, originSet: true };
    case 'xfh https other origin':
      return { host: ownHost, headers: { 'x-forwarded-host': 'chamber.example.test', 'x-forwarded-proto': 'https', origin: 'https://other.example.test', 'sec-fetch-site': 'cross-site' }, originSet: true };
    case 'xff loopback': return { host: ownHost, headers: { 'x-forwarded-for': '127.0.0.1' } };
    case 'xff public': return { host: ownHost, headers: { 'x-forwarded-for': '203.0.113.9' } };
    case 'forwarded': return { host: ownHost, headers: { forwarded: 'for=203.0.113.9;proto=https;host=chamber.example.test' } };
    case 'cf-connecting-ip': return { host: ownHost, headers: { 'cf-connecting-ip': '203.0.113.9' } };
    case 'x-real-ip': return { host: ownHost, headers: { 'x-real-ip': '203.0.113.9' } };
    case 'origin own': return { host: ownHost, headers: { origin: serverUrl, 'sec-fetch-site': 'same-origin' }, originSet: true };
    case 'origin foreign': return { host: ownHost, headers: { origin: 'https://elsewhere.invalid', 'sec-fetch-site': 'cross-site' }, originSet: true };
    case 'origin null': return { host: ownHost, headers: { origin: 'null' }, originSet: true };
    case 'origin openchamber-ui': return { host: ownHost, headers: { origin: 'openchamber-ui://app' }, originSet: true };
    case 'origin capacitor': return { host: ownHost, headers: { origin: 'capacitor://localhost' }, originSet: true };
    case 'origin https localhost': return { host: ownHost, headers: { origin: 'https://localhost' }, originSet: true };
    case 'cors preflight foreign':
      return { host: ownHost, method: 'OPTIONS', originSet: true, headers: { origin: 'https://elsewhere.invalid', 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' } };
    case 'cors preflight own':
      return { host: ownHost, method: 'OPTIONS', originSet: true, headers: { origin: serverUrl, 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' } };
  }
}

// The cookie name the old server folds from the request's host port.
export function cookieNameFor(host: string) {
  let port: string | null = null;
  if (host.startsWith('[')) {
    const end = host.indexOf(']');
    if (end >= 0 && host.slice(end + 1).startsWith(':') && /^\d+$/.test(host.slice(end + 2))) port = host.slice(end + 2);
  } else {
    const match = host.match(/:(\d+)$/);
    port = match ? (match[1] as string) : null;
  }
  const numberPort = port ? Number.parseInt(port, 10) : 0;
  return port && Number.isFinite(numberPort) && numberPort > 0 ? `oc_ui_session_${port}` : 'oc_ui_session';
}

// The folders of a person who never asked for private ones: the old server left a profile at 0755, and with
// umask 002 the group can write to a home. Stands that made them 0700 hid a server that refused to start.
export const ordinaryFolders = (dir: string) => { chmodSync(path.join(dir, 'data'), 0o755); chmodSync(path.join(dir, 'home'), 0o775); };

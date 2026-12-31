import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { AuthenticatorTransportFuture } from '@simplewebauthn/server';
import { z } from 'zod';
import { binding } from '../../native.js';
import { openChamberDataDir } from '../shared/data-dir.js';
import { hasProperties, isNumber, isRecord, isString } from '../shared/object-guards.js';
import type { Request } from '../../../contracts/lib/shared/http-contracts.js';
import type * as API from '../../../contracts/lib/ui-auth/ui-passkeys.js';
export type { PasskeyAccount, PasskeyOptions, StoredPasskey } from '../../../contracts/lib/ui-auth/ui-passkeys.js';

type Controller = ReturnType<typeof API.createUiPasskeys>;
type Label = Parameters<Controller['renamePasskey']>[2];
interface Store { version: 1; userID: string; passwordBinding: string | undefined; passkeys: API.StoredPasskey[] }
interface Challenge { challenge: string; origins: string[]; rpID: string; label: string; expiresAt: number }
const hostOf = binding<(value: string) => string>('uiAuth.host');
const labelOf = binding<(value: Label, fallback: string) => string>('uiAuth.label');
const customOf = (value: Label) => labelOf(value, '') || null;
const defaultStore = path.join(openChamberDataDir(), 'ui-passkeys.json');
const token = (bytes: number) => randomBytes(bytes).toString('base64url');
const fail = (message: string, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const webauthn = () => import('@simplewebauthn/server');
const firstOf = (value: string | string[] | undefined) => isString(value) ? value.split(',')[0]?.trim() ?? '' : '';
const hostHeader = ({ headers }: Pick<Request, 'headers'>) => firstOf(headers['x-forwarded-host']) || (isString(headers.host) ? headers.host.trim() : '');
export const getCurrentRequestOrigin: typeof API.getCurrentRequestOrigin = req => {
  const encrypted = req.socket && 'encrypted' in req.socket && req.socket.encrypted;
  const protocol = firstOf(req.headers['x-forwarded-proto']).toLowerCase() || (encrypted ? 'https' : 'http');
  const host = hostHeader(req);
  return host && `${protocol}://${host}`;
};
const siteOf = (req: Request) => hostOf(hostHeader(req) || req.hostname || '');
function parsePasskey(row: Label): API.StoredPasskey[] {
  if (!isRecord(row) || !isString(row.id) || !isString(row.publicKey) || !isString(row.rpID)) return [];
  const number = (value: Label, fallback: number) => isNumber(value) ? value : fallback;
  return [{
    id: row.id, publicKey: row.publicKey, counter: isNumber(row.counter) && Number.isFinite(row.counter) ? row.counter : 0,
    transports: Array.isArray(row.transports) ? row.transports.filter(isString) : [],
    deviceType: isString(row.deviceType) ? row.deviceType : 'singleDevice', backedUp: row.backedUp === true,
    createdAt: number(row.createdAt, Date.now()), lastUsedAt: isNumber(row.lastUsedAt) ? row.lastUsedAt : null,
    label: labelOf(row.label, 'Unnamed device'), customLabel: customOf(row.customLabel), rpID: row.rpID,
    accountId: isString(row.accountId) ? row.accountId : null, accessEpoch: isNumber(row.accessEpoch) ? row.accessEpoch : null,
  }];
}
const publicOf = ({ id, label, customLabel, createdAt, lastUsedAt, deviceType, backedUp }: API.StoredPasskey) =>
  ({ id, label: customLabel ?? label, customLabel, createdAt, lastUsedAt, deviceType, backedUp });
const wireTransports = z.array(z.custom<AuthenticatorTransportFuture>(isString));
const onWire = <T extends { transports: string[] }>(rows: T[]) => rows.map(row => ({ ...row, transports: wireTransports.parse(row.transports) }));
const describe = ({ id, transports }: API.StoredPasskey) => ({ id, transports });
export const createUiPasskeys: typeof API.createUiPasskeys = ({ passwordBinding, readSettingsFromDiskMigrated, storeFile = defaultStore } = {}) => {
  const registrations = new Map<string, Challenge>();
  const logins = new Map<string, Challenge>();
  function save(store: Store) {
    fs.mkdirSync(path.dirname(storeFile), { recursive: true });
    fs.writeFileSync(storeFile, JSON.stringify(store, null, 2));
  }
  function load() {
    let store: Store = { version: 1, userID: token(32), passwordBinding, passkeys: [] };
    try {
      if (fs.existsSync(storeFile)) {
        const raw = JSON.parse(fs.readFileSync(storeFile, 'utf8'));
        store = {
          version: 1, userID: isString(raw?.userID) && raw.userID ? raw.userID : store.userID,
          passwordBinding: isString(raw?.passwordBinding) ? raw.passwordBinding : '',
          passkeys: Array.isArray(raw?.passkeys) ? raw.passkeys.flatMap(parsePasskey) : [],
        };
      }
    } catch (error) {
      console.warn('[UI Passkeys] Failed to read passkey store:', (hasProperties(error) && error.message) || error);
    }
    if (!passwordBinding) {
      if (!store.passkeys.length && !store.passwordBinding) return store;
      store = { ...store, passkeys: [], passwordBinding: '' };
      save(store);
    } else if (store.passwordBinding !== passwordBinding) {
      store = { version: 1, userID: store.userID, passwordBinding, passkeys: [] };
      save(store);
    } else if (!fs.existsSync(storeFile)) save(store);
    return store;
  }
  const replace = (store: Store, passkeys: API.StoredPasskey[]) => save({ ...store, passwordBinding, passkeys });
  function requirePassword() {
    if (!passwordBinding) throw fail('Passkeys require UI password protection to be enabled');
  }
  const here = (rows: API.StoredPasskey[], rpID: string) => rows.filter(row => row.rpID === rpID);
  function locate(req: Request, id: string) {
    if (!id) throw fail('Passkey ID is required');
    const store = load();
    const rpID = siteOf(req);
    const found = store.passkeys.find(row => row.id === id && row.rpID === rpID);
    if (!found) throw fail('Passkey not found for this host', 404);
    const matches = (row: API.StoredPasskey) => row.id === id && row.rpID === rpID;
    return { store, rpID, found, matches };
  }
  async function originsOf(req: Request) {
    const origins = new Set([getCurrentRequestOrigin(req)].filter(Boolean));
    const settings = await Promise.resolve(readSettingsFromDiskMigrated).then(read => read?.()).catch(() => undefined);
    const configured = isString(settings?.publicOrigin) ? URL.parse(settings.publicOrigin.trim()) : null;
    if (configured) origins.add(configured.origin);
    return [...origins];
  }
  function sweep(challenges: Map<string, Challenge>) {
    const now = Date.now();
    for (const [id, { expiresAt }] of challenges) if (now >= expiresAt) challenges.delete(id);
  }
  async function remember(challenges: Map<string, Challenge>, req: Request, rpID: string, challenge: string, label = '') {
    const requestId = token(16);
    challenges.set(requestId, { challenge, origins: await originsOf(req), rpID, label, expiresAt: Date.now() + 300000 });
    return requestId;
  }
  function take(challenges: Map<string, Challenge>, id: Label, message: string) {
    const record = isString(id) && id ? challenges.get(id) : undefined;
    if (!record || !isString(id)) throw fail(message);
    challenges.delete(id);
    return record;
  }
  const expectation = ({ challenge, origins, rpID }: Challenge) =>
    ({ expectedChallenge: challenge, expectedOrigin: origins, expectedRPID: [rpID], requireUserVerification: true as const });
  return {
    enabled: !!passwordBinding,
    isLocalRpId: (rpID): rpID is '127.0.0.1' | '::1' | 'localhost' => ['localhost', '127.0.0.1', '::1'].includes(rpID),
    dispose() {
      registrations.clear();
      logins.clear();
    },
    getStatus(req) {
      const { passkeys } = load();
      const rpID = siteOf(req);
      const passkeyCount = rpID ? here(passkeys, rpID).length : 0;
      return { enabled: !!passwordBinding, hasPasskeys: passkeyCount > 0, passkeyCount, rpID };
    },
    listPasskeys(req) {
      requirePassword();
      const { passkeys } = load();
      const rpID = siteOf(req);
      return rpID ? here(passkeys, rpID).map(publicOf) : [];
    },
    revokePasskey(req, passkeyId) {
      requirePassword();
      const { store, rpID, matches } = locate(req, isString(passkeyId) ? passkeyId.trim() : '');
      const rest = store.passkeys.filter(row => !matches(row));
      replace(store, rest);
      return { revoked: true, passkeyCount: here(rest, rpID).length };
    },
    renamePasskey(req, passkeyId, label) {
      requirePassword();
      const { store, found, matches } = locate(req, passkeyId ? `${passkeyId}`.trim() : '');
      const customLabel = customOf(label);
      replace(store, store.passkeys.map(row => matches(row) ? { ...row, customLabel } : row));
      return { renamed: true, passkey: publicOf({ ...found, customLabel }) };
    },
    clearAllPasskeys() {
      requirePassword();
      const store = load();
      replace({ ...store, userID: token(32) }, []);
      return { cleared: true, clearedCount: store.passkeys.length };
    },
    async beginRegistration(req, { label } = {}) {
      requirePassword();
      sweep(registrations);
      const rpID = siteOf(req);
      if (!rpID) throw fail('Unable to resolve a valid passkey host for this request');
      if (!getCurrentRequestOrigin(req)) throw fail('Unable to resolve a valid passkey origin for this request');
      const { userID, passkeys } = load();
      const optionsJSON = await (await webauthn()).generateRegistrationOptions({
        rpName: 'OpenChamber', rpID, userID: Uint8Array.from(Buffer.from(userID, 'base64url')),
        userName: 'openchamber-ui', userDisplayName: 'OpenChamber UI', attestationType: 'none',
        excludeCredentials: here(passkeys, rpID).map(describe), authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
      });
      const requestId = await remember(registrations, req, rpID, optionsJSON.challenge, labelOf(label, 'This device'));
      return { requestId, optionsJSON: { ...optionsJSON, excludeCredentials: onWire(optionsJSON.excludeCredentials) } };
    },
    async finishRegistration(input, account = null) {
      const payload = hasProperties(input) ? input : undefined;
      requirePassword();
      sweep(registrations);
      const store = load();
      const record = take(registrations, payload?.requestId, 'Passkey setup has expired. Please try again.');
      const { registrationInfo, verified } = await (await webauthn()).verifyRegistrationResponse({ response: payload?.response, ...expectation(record) });
      if (!verified || !registrationInfo) throw fail('Passkey registration could not be verified');
      const { credential, credentialDeviceType: deviceType, credentialBackedUp: backedUp } = registrationInfo;
      const { rpID, label } = record;
      const passkeys = [...store.passkeys.filter(({ id }) => id !== credential.id), {
        id: credential.id, publicKey: Buffer.from(credential.publicKey).toString('base64url'), counter: credential.counter,
        transports: Array.isArray(credential.transports) ? credential.transports.filter(isString) : [],
        deviceType, backedUp, createdAt: Date.now(), lastUsedAt: null, label, rpID,
        accountId: account?.accountId ?? null, accessEpoch: account?.accessEpoch ?? null,
      }];
      replace(store, passkeys);
      return { verified: true, passkeyCount: here(passkeys, rpID).length };
    },
    async beginAuthentication(req) {
      requirePassword();
      sweep(logins);
      const { passkeys } = load();
      const rpID = siteOf(req);
      const known = here(passkeys, rpID);
      if (!rpID || !known.length) throw fail('No passkeys are registered for this host yet', 404);
      const optionsJSON = await (await webauthn()).generateAuthenticationOptions({ rpID, userVerification: 'required', allowCredentials: known.map(describe) });
      const requestId = await remember(logins, req, rpID, optionsJSON.challenge);
      return { requestId, optionsJSON: { ...optionsJSON, allowCredentials: onWire(optionsJSON.allowCredentials) } };
    },
    async finishAuthentication(input) {
      const payload = hasProperties(input) ? input : undefined;
      requirePassword();
      sweep(logins);
      const response = payload?.response;
      const store = load();
      const passkey = store.passkeys.find(({ id }) => id === (hasProperties(response) ? response.id : undefined));
      if (!passkey) throw fail('That passkey is not registered for this OpenChamber instance', 404);
      const record = take(logins, payload?.requestId, 'Passkey sign-in has expired. Please try again.');
      const { id, publicKey, counter, transports, accountId, accessEpoch } = passkey;
      const { authenticationInfo, verified } = await (await webauthn()).verifyAuthenticationResponse({
        response, ...expectation(record), credential: { id, publicKey: Buffer.from(publicKey, 'base64url'), counter, transports },
      });
      if (!verified || !authenticationInfo) throw fail('Passkey sign-in could not be verified');
      const used = { counter: authenticationInfo.newCounter, lastUsedAt: Date.now() };
      replace(store, store.passkeys.map(row => row.id === id ? { ...row, ...used } : row));
      return { verified: true, account: accountId === null ? null : { accountId, accessEpoch: accessEpoch ?? 0 } };
    },
  };
};

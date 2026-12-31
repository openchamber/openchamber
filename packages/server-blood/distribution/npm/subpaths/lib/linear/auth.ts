import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { binding } from '../../native.js';
import { updateRawSettingsFile } from '../settings/settings-update-read.js';
import { publishFileChange } from '../shared/file-publication.js';
import { readTrimmedString as trim, isPlainObject, readEnv } from './parse.js';
import { writeJsonFile } from './json-file.js';
import type * as API from '../../../contracts/lib/linear/auth.js';
export type { LinearAuth, LinearUser, LinearOrganization } from '../../../contracts/lib/linear/auth.js';

type Auth = API.LinearAuth;
type Input = Parameters<typeof API.setLinearAuth>[0];
const normalize = binding<(doc: unknown, strict: boolean) => { list: Auth[]; changed: boolean } | null>('linear.list');
const save = binding<(rows: Auth[], input: Input, activate: boolean) => Auth>('linear.save');
const select = binding<(rows: Auth[], id: string, activate?: boolean) => Auth | null>('linear.select');
const stale = binding<typeof API.isLinearAccessTokenStale>('linear.stale');
const file = (name: string) => path.resolve(readEnv('OPENCHAMBER_DATA_DIR') || path.join(os.homedir(), '.config', 'openchamber'), name);
const settings = () => file('settings.json');
export const getLinearAuthFilePath = () => file('linear-auth.json');
function read(target: string) {
  if (!fs.existsSync(target)) return null;
  try {
    const text = fs.readFileSync(target, 'utf8').trim();
    if (!text) return null;
    const data: unknown = JSON.parse(text);
    return isPlainObject(data) ? data : null;
  } catch (error) {
    console.error('Failed to read Linear auth file:', error);
    return null;
  }
}
function persist(workspaces: Auth[], user: boolean) {
  const target = getLinearAuthFilePath();
  if (workspaces.length) writeJsonFile(target, { workspaces });
  else if (fs.existsSync(target)) fs.unlinkSync(target);
  else return;
  publishFileChange(target, user);
}
function entries() {
  const result = normalize(read(getLinearAuthFilePath()), false);
  if (result?.changed) persist(result.list, false);
  return result?.list ?? [];
}
export const getLinearAuth = () => select(entries(), '');
export const getLinearAuthByWorkspaceId: typeof API.getLinearAuthByWorkspaceId = id => select(entries(), trim(id));
export const getLinearAuthWorkspaces: typeof API.getLinearAuthWorkspaces = () =>
  entries().map(({ workspaceId: id, organization, current, user, authorizedAt, createdAt }) => ({
    id, name: organization?.name || null, urlKey: organization?.urlKey || null, current, user,
    authorizedAt: authorizedAt || createdAt || null,
  }));
export const listLinearOAuthAccounts: typeof API.listLinearOAuthAccounts = (target = getLinearAuthFilePath()) => {
  let text;
  try { text = fs.readFileSync(target, 'utf8'); } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return [];
    throw new Error('Linear auth is unavailable');
  }
  const doc: unknown = JSON.parse(text);
  const result = isPlainObject(doc) && normalize(doc, true);
  if (!result) throw new Error('Linear auth is unavailable');
  return result.list.map(({ workspaceId: account, organization, user }) => ({
    provider: 'linear', instance: null, account, label: organization?.name ?? user?.displayName ?? account,
  }));
};
export const setLinearAuth: typeof API.setLinearAuth = (input, options = {}) => {
  if (!trim(input?.accessToken)) throw new Error('accessToken is required');
  const rows = entries();
  const activate = options.activate !== false;
  const next = save(rows, input, activate);
  persist(rows, activate);
  return next;
};
export const activateLinearAuth = (workspaceId: string) => {
  const id = trim(workspaceId);
  if (!id) return false;
  const rows = entries();
  if (!select(rows, id, true)) return false;
  persist(rows, true);
  return true;
};
export const clearLinearAuth: typeof API.clearLinearAuth = workspaceId => {
  try {
    const rows = entries();
    if (!rows.length) return true;
    const selected = select(rows, trim(workspaceId));
    const remaining = rows.filter(row => row !== selected);
    if (remaining[0] && !select(remaining, '')) remaining[0].current = true;
    persist(remaining, true);
    return true;
  } catch (error) {
    console.error('Failed to clear Linear auth file:', error);
    return false;
  }
};
export const isLinearAccessTokenStale: typeof API.isLinearAccessTokenStale = (expiry, now = Date.now()) => stale(expiry, now);
export const toLinearPublicStatus: typeof API.toLinearPublicStatus = (auth, workspaces = getLinearAuthWorkspaces()) =>
  auth?.accessToken ? { connected: true, user: auth.user || null, organization: auth.organization || null,
    scope: auth.scope || undefined, workspaces } : { connected: false };
export const DEFAULT_LINEAR_CLIENT_ID_VALUE = '91bbe26a69a2c8568d3683f1e01e776c';
const setting = (env: string, field: string) => readEnv(`OPENCHAMBER_LINEAR_${env}`) || trim(read(settings())?.[field]);
export const getLinearClientId = () => setting('CLIENT_ID', 'linearClientId') || DEFAULT_LINEAR_CLIENT_ID_VALUE;
export const getLinearClientSecret = () => setting('CLIENT_SECRET', 'linearClientSecret');
export const getLinearScopes = () => setting('SCOPES', 'linearScopes') || 'read,write,comments:create';
export const getLinearBrokerUrl = () => (setting('BROKER_URL', 'linearBrokerUrl') || 'https://api.openchamber.dev/v1/oauth/linear').replace(/\/+$/, '');
export const getLinearRedirectUri = () => setting('REDIRECT_URI', 'linearRedirectUri') || `${getLinearBrokerUrl()}/callback`;
export const getLinearSessionCommentsEnabled = () => read(settings())?.linearSessionComments === true;
export async function setLinearSessionCommentsEnabled(enabled: boolean) {
  const next = enabled === true;
  await updateRawSettingsFile(settings(), doc => { doc.linearSessionComments = next; });
  return next;
}

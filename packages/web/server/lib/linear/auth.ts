import fs from 'fs';
import path from 'path';
import os from 'os';
import { updateRawSettingsFile } from '../settings/settings-update-read.js';
import { publishFileChange } from '../shared/file-publication.js';
import { isPlainObject, readEnv, readFiniteNumber, readTrimmedString } from './parse.js';

export interface LinearUser {
  id: string;
  name: string | null;
  displayName: string | null;
  email: string | null;
  avatarUrl: string | null;
}

export interface LinearOrganization {
  id: string;
  name: string;
  urlKey: string | null;
}

export interface LinearAuth {
  accessToken: string;
  refreshToken: string | null;
  tokenType: string;
  expiresAt: number | null;
  scope: string;
  createdAt: number | null;
  authorizedAt: number | null;
  user: LinearUser | null;
  organization: LinearOrganization | null;
  current: boolean;
  workspaceId: string;
}

interface LinearAuthInput {
  accessToken?: unknown;
  refreshToken?: unknown;
  tokenType?: unknown;
  expiresAt?: unknown;
  scope?: unknown;
  createdAt?: unknown;
  authorizedAt?: unknown;
  user?: unknown;
  organization?: unknown;
  current?: unknown;
  workspaceId?: unknown;
}

interface LinearAuthDocument extends LinearAuthInput {
  workspaces?: unknown;
}

interface LinearUserInput {
  id?: unknown;
  name?: unknown;
  displayName?: unknown;
  email?: unknown;
  avatarUrl?: unknown;
}

interface LinearOrganizationInput {
  id?: unknown;
  name?: unknown;
  urlKey?: unknown;
}

interface LinearWorkspaceInput {
  organization?: Pick<LinearOrganizationInput, 'id'> | null;
  user?: Pick<LinearUserInput, 'id'> | null;
  workspaceId?: unknown;
}

interface LinearSettings {
  linearClientId?: unknown;
  linearClientSecret?: unknown;
  linearScopes?: unknown;
  linearBrokerUrl?: unknown;
  linearRedirectUri?: unknown;
  linearSessionComments?: unknown;
}

const DEFAULT_LINEAR_CLIENT_ID = '91bbe26a69a2c8568d3683f1e01e776c';
const DEFAULT_LINEAR_SCOPES = 'read,write,comments:create';
const DEFAULT_LINEAR_BROKER_URL = 'https://api.openchamber.dev/v1/oauth/linear';
const ACCESS_TOKEN_REFRESH_SKEW_MS = 2 * 60_000;
const LEGACY_WORKSPACE_ID = 'legacy';
const SESSION_COMMENTS_SETTING_KEY = 'linearSessionComments';

function resolveDataDir() {
  const fromEnv = readEnv('OPENCHAMBER_DATA_DIR');
  if (fromEnv) {
    return path.resolve(fromEnv);
  }
  return path.join(os.homedir(), '.config', 'openchamber');
}

function storageFile() {
  return path.join(resolveDataDir(), 'linear-auth.json');
}

function settingsFile() {
  return path.join(resolveDataDir(), 'settings.json');
}

function ensureStorageDir() {
  const dir = resolveDataDir();
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function readJsonFile(filePath: string) {
  if (!fs.existsSync(filePath)) {
    return null;
  }
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const trimmed = raw.trim();
    if (!trimmed) {
      return null;
    }
    const parsed: unknown = JSON.parse(trimmed);
    if (!isPlainObject(parsed)) {
      return null;
    }
    return parsed;
  } catch (error) {
    console.error('Failed to read Linear auth file:', error);
    return null;
  }
}

function writeJsonFile(filePath: string, payload: { workspaces: LinearAuth[] } | LinearSettings) {
  ensureStorageDir();
  const tmpFile = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(payload, null, 2), 'utf8');
  try {
    fs.chmodSync(tmpFile, 0o600);
  } catch {
    void 0;
  }
  fs.renameSync(tmpFile, filePath);
  try {
    fs.chmodSync(filePath, 0o600);
  } catch {
    void 0;
  }
}

function normalizeUser(user: LinearUserInput): LinearUser | null {
  const id = readTrimmedString(user.id);
  if (!id) {
    return null;
  }
  return {
    id,
    name: readTrimmedString(user.name) || null,
    displayName: readTrimmedString(user.displayName) || null,
    email: readTrimmedString(user.email) || null,
    avatarUrl: readTrimmedString(user.avatarUrl) || null,
  };
}

function normalizeOrganization(organization: LinearOrganizationInput): LinearOrganization | null {
  const id = readTrimmedString(organization.id);
  const name = readTrimmedString(organization.name);
  if (!id || !name) {
    return null;
  }
  return {
    id,
    name,
    urlKey: readTrimmedString(organization.urlKey) || null,
  };
}

function resolveLinearWorkspaceId({ organization, user, workspaceId }: LinearWorkspaceInput = {}) {
  const explicit = readTrimmedString(workspaceId);
  if (explicit) return explicit;
  const organizationId = organization ? readTrimmedString(organization.id) : '';
  if (organizationId) return organizationId;
  const userId = user ? readTrimmedString(user.id) : '';
  if (userId) return `user:${userId}`;
  return LEGACY_WORKSPACE_ID;
}

function normalizeAuthEntry(raw: LinearAuthInput): LinearAuth | null {
  if (!isPlainObject(raw)) {
    return null;
  }
  const accessToken = readTrimmedString(raw.accessToken);
  if (!accessToken) {
    return null;
  }
  const rawUser = raw.user;
  const user = isPlainObject(rawUser) ? normalizeUser(rawUser) : null;
  const rawOrganization = raw.organization;
  const organization = isPlainObject(rawOrganization) ? normalizeOrganization(rawOrganization) : null;
  return {
    accessToken,
    refreshToken: readTrimmedString(raw.refreshToken) || null,
    tokenType: readTrimmedString(raw.tokenType) || 'bearer',
    expiresAt: readFiniteNumber(raw.expiresAt),
    scope: readTrimmedString(raw.scope),
    createdAt: readFiniteNumber(raw.createdAt),
    authorizedAt: readFiniteNumber(raw.authorizedAt) || readFiniteNumber(raw.createdAt),
    user,
    organization,
    current: Boolean(raw.current),
    workspaceId: resolveLinearWorkspaceId({
      organization,
      user,
      workspaceId: raw.workspaceId,
    }),
  };
}

function normalizeAuthList(raw: LinearAuthDocument | null) {
  const source = Array.isArray(raw?.workspaces)
    ? raw.workspaces
    : (raw?.accessToken ? [raw] : []);
  const list = source.map((entry: LinearAuthInput) => normalizeAuthEntry(entry)).filter((entry) => entry !== null);

  if (!list.length) {
    return { list: [], changed: Boolean(raw && (raw.accessToken || Array.isArray(raw.workspaces))) };
  }

  let changed = Array.isArray(raw?.workspaces) === false && Boolean(raw?.accessToken);
  const seen = new Set<string>();
  const deduped: LinearAuth[] = [];
  for (const entry of list) {
    if (seen.has(entry.workspaceId)) {
      changed = true;
      continue;
    }
    seen.add(entry.workspaceId);
    deduped.push(entry);
  }

  let currentFound = false;
  deduped.forEach((entry) => {
    if (entry.current && !currentFound) {
      currentFound = true;
    } else if (entry.current && currentFound) {
      entry.current = false;
      changed = true;
    }
  });

  if (!currentFound && deduped[0]) {
    deduped[0].current = true;
    changed = true;
  }

  return { list: deduped, changed };
}

function readAuthList() {
  const data = readJsonFile(storageFile());
  if (!data) {
    return [];
  }
  const { list, changed } = normalizeAuthList(data);
  if (changed) {
    writeAuthList(list);
  }
  return list;
}

function writeAuthList(list: LinearAuth[], user = false) {
  const filePath = storageFile();
  if (!list.length) {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
      publishFileChange(filePath, user);
    }
    return;
  }
  writeJsonFile(filePath, { workspaces: list });
  publishFileChange(filePath, user);
}

function readSettings(): LinearSettings {
  return readJsonFile(settingsFile()) || {};
}

function readSettingString(key: keyof LinearSettings) {
  const stored = readSettings()[key];
  return readTrimmedString(stored);
}

export function getLinearAuth(): LinearAuth | null {
  const list = readAuthList();
  if (!list.length) {
    return null;
  }
  return list.find((entry) => entry.current) || list[0] || null;
}

export function getLinearAuthByWorkspaceId(workspaceId?: string | null) {
  const id = readTrimmedString(workspaceId);
  if (!id) {
    return getLinearAuth();
  }
  return readAuthList().find((entry) => entry.workspaceId === id) || null;
}

export function getLinearAuthWorkspaces() {
  return readAuthList().map((entry) => ({
    id: entry.workspaceId,
    name: entry.organization?.name || null,
    urlKey: entry.organization?.urlKey || null,
    current: Boolean(entry.current),
    user: entry.user || null,
    authorizedAt: entry.authorizedAt || entry.createdAt || null,
  }));
}

export function listLinearOAuthAccounts(file = storageFile()) {
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return [];
    throw new Error('Linear auth is unavailable');
  }
  const parsed: unknown = JSON.parse(raw);
  if (!isPlainObject(parsed)) throw new Error('Linear auth is unavailable');
  const entries = Array.isArray(parsed.workspaces) ? parsed.workspaces : [parsed];
  if (entries.some((entry) => !isPlainObject(entry) || !normalizeAuthEntry(entry))) throw new Error('Linear auth is unavailable');
  return normalizeAuthList(parsed).list.map(({ workspaceId, organization, user }) => ({
    provider: 'linear', instance: null, account: workspaceId, label: organization?.name ?? user?.displayName ?? workspaceId,
  }));
}

export function setLinearAuth(input: LinearAuthInput, options: { activate?: boolean } = {}) {
  const accessToken = readTrimmedString(input?.accessToken);
  if (!accessToken) {
    throw new Error('accessToken is required');
  }
  const activate = options.activate !== false;
  const list = readAuthList();
  const current = list.find((entry) => entry.current) || list[0] || null;

  let nextUser = current?.user || null;
  if (Object.prototype.hasOwnProperty.call(input, 'user')) {
    const user = input.user;
    nextUser = isPlainObject(user) ? normalizeUser(user) : null;
  }
  let nextOrganization = current?.organization || null;
  if (Object.prototype.hasOwnProperty.call(input, 'organization')) {
    const organization = input.organization;
    nextOrganization = isPlainObject(organization) ? normalizeOrganization(organization) : null;
  }
  const workspaceId = resolveLinearWorkspaceId({
    organization: nextOrganization,
    user: nextUser,
    workspaceId: input?.workspaceId || (nextOrganization || nextUser ? '' : current?.workspaceId),
  });

  const existingIndex = list.findIndex((entry) => entry.workspaceId === workspaceId);
  const previous = existingIndex >= 0 ? list[existingIndex] : (
    nextOrganization || nextUser ? null : current
  );
  const targetIndex = existingIndex >= 0
    ? existingIndex
    : (previous && !nextOrganization && !nextUser ? list.indexOf(previous) : -1);
  const wasCurrent = previous?.current === true;

  const next: LinearAuth = {
    accessToken,
    refreshToken: Object.prototype.hasOwnProperty.call(input, 'refreshToken')
      ? (readTrimmedString(input.refreshToken) || null)
      : previous?.refreshToken || null,
    tokenType: readTrimmedString(input?.tokenType) || previous?.tokenType || 'bearer',
    expiresAt: readFiniteNumber(input?.expiresAt) ?? previous?.expiresAt ?? null,
    scope: readTrimmedString(input?.scope) || previous?.scope || '',
    createdAt: previous?.createdAt || Date.now(),
    authorizedAt: Object.prototype.hasOwnProperty.call(input, 'authorizedAt')
      ? (readFiniteNumber(input.authorizedAt) || Date.now())
      : (activate ? Date.now() : (previous?.authorizedAt || previous?.createdAt || Date.now())),
    user: nextUser,
    organization: nextOrganization,
    current: false,
    workspaceId,
  };

  if (targetIndex >= 0) {
    list[targetIndex] = next;
  } else {
    list.push(next);
  }

  const writtenIndex = targetIndex >= 0 ? targetIndex : list.length - 1;
  if (activate || !list.some((entry) => entry.current)) {
    list.forEach((entry, index) => {
      entry.current = index === writtenIndex;
    });
  } else {
    next.current = wasCurrent;
  }

  writeAuthList(list, options.activate !== false);
  return next;
}

export function activateLinearAuth(workspaceId: string) {
  const id = readTrimmedString(workspaceId);
  if (!id) {
    return false;
  }
  const list = readAuthList();
  const index = list.findIndex((entry) => entry.workspaceId === id);
  if (index === -1) {
    return false;
  }
  list.forEach((entry, idx) => {
    entry.current = idx === index;
  });
  writeAuthList(list, true);
  return true;
}

export function clearLinearAuth(workspaceId?: string | null) {
  try {
    const list = readAuthList();
    if (!list.length) {
      return true;
    }
    const id = readTrimmedString(workspaceId);
    const remaining = id
      ? list.filter((entry) => entry.workspaceId !== id)
      : list.filter((entry) => !entry.current);
    if (!remaining.length) {
      writeAuthList([], true);
      return true;
    }
    if (!remaining.some((entry) => entry.current)) {
      const first = remaining[0];
      if (first) first.current = true;
    }
    writeAuthList(remaining, true);
    return true;
  } catch (error) {
    console.error('Failed to clear Linear auth file:', error);
    return false;
  }
}

export function isLinearAccessTokenStale(expiresAt: number | null | undefined, now = Date.now()) {
  const expiry: number | null = readFiniteNumber(expiresAt);
  if (expiry == null) {
    return true;
  }
  return expiry - ACCESS_TOKEN_REFRESH_SKEW_MS <= now;
}

export function toLinearPublicStatus(auth: LinearAuth | null | undefined, workspaces = getLinearAuthWorkspaces()) {
  if (!auth?.accessToken) {
    return { connected: false };
  }
  return {
    connected: true,
    user: auth.user || null,
    organization: auth.organization || null,
    scope: auth.scope || undefined,
    workspaces,
  };
}

export function getLinearClientId() {
  const fromEnv = readEnv('OPENCHAMBER_LINEAR_CLIENT_ID');
  if (fromEnv) return fromEnv;
  const stored = readSettingString('linearClientId');
  if (stored) return stored;
  return DEFAULT_LINEAR_CLIENT_ID;
}

export function getLinearClientSecret() {
  const fromEnv = readEnv('OPENCHAMBER_LINEAR_CLIENT_SECRET');
  if (fromEnv) return fromEnv;
  return readSettingString('linearClientSecret');
}

export function getLinearScopes() {
  const fromEnv = readEnv('OPENCHAMBER_LINEAR_SCOPES');
  if (fromEnv) return fromEnv;
  const stored = readSettingString('linearScopes');
  if (stored) return stored;
  return DEFAULT_LINEAR_SCOPES;
}

export function getLinearBrokerUrl() {
  const fromEnv = readEnv('OPENCHAMBER_LINEAR_BROKER_URL');
  if (fromEnv) return fromEnv.replace(/\/+$/, '');
  const stored = readSettingString('linearBrokerUrl');
  if (stored) return stored.replace(/\/+$/, '');
  return DEFAULT_LINEAR_BROKER_URL;
}

export function getLinearRedirectUri() {
  const fromEnv = readEnv('OPENCHAMBER_LINEAR_REDIRECT_URI');
  if (fromEnv) return fromEnv;
  const stored = readSettingString('linearRedirectUri');
  if (stored) return stored;
  return `${getLinearBrokerUrl()}/callback`;
}

export function getLinearSessionCommentsEnabled() {
  return readSettings()[SESSION_COMMENTS_SETTING_KEY] === true;
}

export async function setLinearSessionCommentsEnabled(enabled: boolean) {
  const next = enabled === true;
  await updateRawSettingsFile(settingsFile(), (settings) => {
    settings[SESSION_COMMENTS_SETTING_KEY] = next;
  });
  return next;
}

export function getLinearAuthFilePath() {
  return storageFile();
}
export const DEFAULT_LINEAR_CLIENT_ID_VALUE = DEFAULT_LINEAR_CLIENT_ID;

import fs from 'node:fs/promises';

import { z } from 'zod';

import type { TrackerOAuthTarget } from '../extension-oauth.js';

const TRACKER_ACCOUNTS_MAX = 32;

const text = (max: number) => z.string().min(1).max(max);

const oauthTargetSchema = z.object({ authorizeUrl: text(2_048), tokenUrl: text(2_048) }).strict();

const credentialSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('token'), token: text(4_096), login: text(256).nullable() }).strict(),
  z.object({
    kind: z.literal('oauth'),
    accessToken: text(8_192),
    refreshToken: text(8_192).nullable(),
    expiresAt: z.number().int().positive().nullable(),
    target: oauthTargetSchema,
  }).strict(),
]);

const accountSchema = z.object({
  id: text(256),
  login: text(256).nullable(),
  name: text(256).optional(),
  avatarUrl: z.string().max(2_048).optional(),
  revision: z.string().uuid(),
  connectedAt: z.number().int().nonnegative(),
  status: z.enum(['valid', 'invalid']),
  invalidReason: text(256).optional(),
  credential: credentialSchema,
}).strict();

const clientSchema = z.object({
  id: text(512),
  secret: text(4_096).optional(),
  target: oauthTargetSchema,
}).strict();

const sessionRecordSchema = z.object({
  identifier: text(128),
  sessionOrigin: text(2_048).nullable(),
  started: z.boolean(),
  completed: z.boolean(),
  failure: z.boolean(),
}).strict();

const trackerSchema = z.object({
  instance: text(2_048).nullable(),
  client: clientSchema.optional(),
  accounts: z.array(accountSchema).max(TRACKER_ACCOUNTS_MAX),
  activeAccountId: text(256).nullable(),
  mapping: z.object({
    defaultProjectPath: text(4_096).nullable(),
    containerProjectPaths: z.record(text(256), text(4_096)),
  }).strict().optional(),
  preferences: z.object({ sessionComments: z.boolean() }).strict().optional(),
  sessions: z.record(text(256), sessionRecordSchema).optional(),
}).strict();

const storeSchema = z.object({
  version: z.literal(1),
  trackers: z.record(z.string().min(1).max(64), trackerSchema),
}).strict();

type TrackerCredential = z.infer<typeof credentialSchema>;
type StoredTrackerAccount = z.infer<typeof accountSchema>;
type StoredTracker = z.infer<typeof trackerSchema>;
type AccountStore = z.infer<typeof storeSchema>;
type PublicAccount = Omit<StoredTrackerAccount, 'credential' | 'revision' | 'name' | 'avatarUrl' | 'invalidReason'> & {
  method: TrackerCredential['kind'];
  name?: string;
  avatarUrl?: string;
  invalidReason?: string;
};

const emptyStore = (): AccountStore => ({ version: 1, trackers: {} });

const corrupt = (persistPath: string, cause: unknown) => Object.assign(new Error(`Tracker accounts could not be read: ${persistPath}`), {
  code: 'INVALID_TRACKER_ACCOUNTS_STORE', cause,
});

const publicAccountOf = (account: StoredTrackerAccount) => {
  const view: PublicAccount = {
    id: account.id,
    login: account.login,
    connectedAt: account.connectedAt,
    status: account.status,
    method: account.credential.kind,
  };
  if (account.name) view.name = account.name;
  if (account.avatarUrl) view.avatarUrl = account.avatarUrl;
  if (account.invalidReason) view.invalidReason = account.invalidReason;
  return view;
};

const publicViewOf = (tracker: StoredTracker | null) => {
  if (!tracker) return { instance: null, accounts: [], activeAccountId: null, hasClient: false };
  return {
    instance: tracker.instance,
    accounts: tracker.accounts.map(publicAccountOf),
    activeAccountId: tracker.activeAccountId,
    hasClient: Boolean(tracker.client),
  };
};

const sameTarget = (a: TrackerOAuthTarget, b: TrackerOAuthTarget) => Boolean(a && b) && a.authorizeUrl === b.authorizeUrl && a.tokenUrl === b.tokenUrl;

const isMissingFile = (value: unknown): value is { code: 'ENOENT' } => value !== null
  && typeof value === 'object' && 'code' in value && value.code === 'ENOENT';

export const createTrackerAccounts = ({ persistPath }: { persistPath: string }) => {
  const readStore = async () => {
    let raw;
    try {
      raw = await fs.readFile(persistPath, 'utf8');
    } catch (error) {
      if (isMissingFile(error)) return emptyStore();
      throw corrupt(persistPath, error);
    }
    if (raw.trim().length === 0) return emptyStore();
    let parsed;
    try {
      parsed = storeSchema.safeParse(JSON.parse(raw));
    } catch (error) {
      throw corrupt(persistPath, error);
    }
    if (!parsed.success) throw corrupt(persistPath, parsed.error);
    return parsed.data;
  };

  const trackerOf = async (providerId: string) => (await readStore()).trackers[providerId] ?? null;

  return Object.freeze({
    read: trackerOf,
    publicView: async (providerId: string) => publicViewOf(await trackerOf(providerId)),
    readClient: async (providerId: string, target: TrackerOAuthTarget) => {
      const client = (await trackerOf(providerId))?.client;
      return client && sameTarget(client.target, target) ? { id: client.id, secret: client.secret ?? '' } : null;
    },
    mapping: async (providerId: string) => (await trackerOf(providerId))?.mapping ?? { defaultProjectPath: null, containerProjectPaths: {} },
    preferences: async (providerId: string) => (await trackerOf(providerId))?.preferences ?? { sessionComments: false },
  });
};

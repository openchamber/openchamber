import { phoneAccountApiUrl } from './phoneAccountSwitch';
import {
  createAccountKeysRuntime,
  KeysUnreadableError,
  type AccountCredential,
  type AccountKeysChangedEvent,
  type AccountKeysRuntime,
  type AccountKeyState,
  type AccountKeyStore,
  type ChannelMessage,
  type DeviceKeys,
  channelMessageSchema,
} from '@openchamber/account-core';
import { registerPlugin } from '@capacitor/core';
import { z } from 'zod';

import { afterDelay } from '@/lib/timing/afterDelay';
import { everyDelay } from '@/lib/timing/everyDelay';

import { readPhoneAccountCredentials } from './phoneAccount';

type AccountKeyPlugin = {
  ensureKeys(options: { alias: string }): Promise<{ encPublicKey: string; signPublicKey: string; created: boolean; secureEnclave: boolean; freshInstall: boolean }>;
  loadKeys(options: { alias: string }): Promise<{ found: boolean; encPublicKey?: string; signPublicKey?: string; freshInstall: boolean }>;
  deriveSharedSecret(options: { alias: string; peerPublicKey: string }): Promise<{ secret: string }>;
  sign(options: { alias: string; message: string }): Promise<{ signature: string }>;
  deleteKeys(options: { alias: string }): Promise<void>;
  readState(options: { alias: string }): Promise<{ data: string | null }>;
  writeState(options: { alias: string; data: string }): Promise<void>;
  deleteState(options: { alias: string }): Promise<void>;
};

const AccountKey = registerPlugin<AccountKeyPlugin>('AccountKey');

export const phoneSecureState = {
  read: async (alias: string) => (await AccountKey.readState({ alias })).data,
  write: (alias: string, data: string) => AccountKey.writeState({ alias, data }),
  remove: (alias: string) => AccountKey.deleteState({ alias }),
};

const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (char) => char.charCodeAt(0));

const pinSchema = z.object({ seq: z.number().int().min(1), digest: z.string() });
const stateSchema = z.object({
  deviceId: z.string(),
  keyspaces: z.record(z.string(), z.object({ incarnation: z.string(), generation: z.number().int().min(1), selfWrap: z.string(), pin: pinSchema })),
  pending: z.discriminatedUnion('type', [
    z.object({ type: z.enum(['setup', 'restore', 'rotate']), keyspace: z.string(), incarnation: z.string(), generation: z.number().int().min(1), head: pinSchema, selfWrap: z.string() }),
    z.object({ type: z.literal('enrol'), keyspace: z.string(), enrolmentId: z.string(), codeKey: z.string(), code: z.string(), expiresAt: z.number(), secret: z.string().optional(),
    challenge: z.object({ nonce: z.string(), deviceId: z.string(), approverSignPub: z.string() }).optional(), matchConfirmed: z.boolean().optional() }),
  ]).nullable(),
});

const aliasOf = (accountId: string, deviceId: string) => `${accountId}.${deviceId}`;

const deviceKeysFrom = (alias: string, encPublicKey: string, signPublicKey: string): DeviceKeys => ({
  encPublicKey: fromBase64(encPublicKey),
  signPublicKey: fromBase64(signPublicKey),
  deriveSharedSecret: async (peer) => fromBase64((await AccountKey.deriveSharedSecret({ alias, peerPublicKey: toBase64(peer) })).secret),
  sign: async (message) => fromBase64((await AccountKey.sign({ alias, message: toBase64(message) })).signature),
});

export const phoneKeyStore = (accountId: string, deviceId: string): AccountKeyStore => {
  const alias = aliasOf(accountId, deviceId);
  return {
    async deviceKeys(create) {
      if (create) {
        const made = await AccountKey.ensureKeys({ alias });
        return deviceKeysFrom(alias, made.encPublicKey, made.signPublicKey);
      }
      const found = await AccountKey.loadKeys({ alias });
      return found.found && found.encPublicKey && found.signPublicKey ? deviceKeysFrom(alias, found.encPublicKey, found.signPublicKey) : null;
    },
    async read(): Promise<AccountKeyState | null> {
      let data: string | null;
      try {
        ({ data } = await AccountKey.readState({ alias }));
      } catch (error) {
        throw new KeysUnreadableError('The phone could not read its account key state', { cause: error });
      }
      if (data === null) return null;
      try {
        return stateSchema.parse(JSON.parse(data));
      } catch (error) {
        throw new KeysUnreadableError('The account key state on this phone is damaged', { cause: error });
      }
    },
    write: (state) => AccountKey.writeState({ alias, data: JSON.stringify(state) }),
    async remove() {
      await AccountKey.deleteState({ alias });
      await AccountKey.deleteKeys({ alias });
    },
  };
};

export const nativeFetch: typeof fetch = async (input, init) => {
  const { CapacitorHttp } = await import('@capacitor/core');
  const url = input instanceof URL ? input.href : typeof input === 'string' ? input : input.url;
  const headers = Object.fromEntries(new Headers(init?.headers).entries());
  const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
  const response = await CapacitorHttp.request({
    url, method: init?.method ?? 'GET', headers, data: body, disableRedirects: true, connectTimeout: 20_000, readTimeout: 20_000, responseType: 'text',
  });
  const text = typeof response.data === 'string' ? response.data : JSON.stringify(response.data ?? null);
  return new Response(text, { status: response.status, headers: { 'content-type': 'application/json' } });
};

const channelUrl = (apiUrl: string) => `${apiUrl.replace(/^http/, 'ws')}/v1/account/channel`;

const openChannel = (credential: AccountCredential, onMessage: (message: ChannelMessage | { t: 'open' }) => void) => {
  let socket: WebSocket | null = null;
  let stopped = false;
  let delay = 1_000;
  let retry: (() => void) | null = null;
  const connect = () => {
    if (stopped) return;
    const current = new WebSocket(channelUrl(credential.apiUrl), ['openchamber.channel', `token.${credential.token}`]);
    socket = current;
    current.onopen = () => {
      delay = 1_000;
      onMessage({ t: 'open' });
    };
    current.onmessage = (event) => {
      try {
        const parsed = channelMessageSchema.safeParse(JSON.parse(String(event.data)));
        if (parsed.success) onMessage(parsed.data);
      } catch {
        return;
      }
    };
    current.onclose = () => {
      if (socket !== current || stopped) return;
      retry = afterDelay(delay, connect);
      delay = Math.min(60_000, delay * 2);
    };
  };
  connect();
  return () => {
    stopped = true;
    retry?.();
    socket?.close();
  };
};

let runtime: AccountKeysRuntime | null = null;
let credentials: AccountCredential[] = [];
const listeners = new Set<(event: AccountKeysChangedEvent) => void>();

export const phoneKeysRuntime = (): AccountKeysRuntime => {
  if (runtime) return runtime;
  const created = createAccountKeysRuntime({
    storeFor: phoneKeyStore,
    forgetAccount: async (accountId, deviceId) => { await phoneKeyStore(accountId, deviceId).remove(); },
    credentials: () => credentials,
    openChannel,
    broadcast: (event) => { for (const listener of listeners) listener(event); },
    fetchImpl: nativeFetch,
    deviceKind: 'mobile',
    timers: {
      after: (callback, ms) => afterDelay(ms, callback),
      every: (callback, ms) => everyDelay(ms, callback),
    },
  });
  if (phoneAccountApiUrl()) created.start();
  runtime = created;
  return created;
};

export const refreshPhoneCredentials = async (allowed: boolean) => {
  credentials = allowed ? await readPhoneAccountCredentials() : [];
  phoneKeysRuntime().accountsChanged();
};

export const forgetPhoneAccount = async (accountId: string, deviceId: string) => {
  credentials = credentials.filter((entry) => entry.accountId !== accountId || entry.deviceId !== deviceId);
  await import('./phonePagesNative').then(({ forgetPhonePages }) => forgetPhonePages(accountId, deviceId)).catch(() => undefined);
  if (runtime) {
    await runtime.forget(accountId, deviceId).catch(() => undefined);
    runtime.accountsChanged();
    return;
  }
  await phoneKeyStore(accountId, deviceId).remove().catch(() => undefined);
};

export const subscribePhoneKeys = (listener: (event: AccountKeysChangedEvent) => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

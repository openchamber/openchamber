import { z } from 'zod';

import {
  getStoredCredential,
  renewStoredCredential,
  type ExchangedLogin,
  type StoredLogin,
} from './auth.js';

export type LoginExchange = (login: {
  methodID: string;
  refresh: string;
  metadata: StoredLogin['metadata'];
}) => Promise<ExchangedLogin>;

export type LoginExchangeInput = Parameters<LoginExchange>[0];

export interface LoginExchangeOptions {
  fetch?: typeof globalThis.fetch;
  now?: () => number;
  userAgent?: string;
}

export type AccountRenewResult =
  | { status: 'renewed'; credentialID: string; expires: number; methodID: string }
  | { status: 'needs_signin'; methodID: string }
  | { status: 'unsupported'; methodID: string }
  | { status: 'not_found' }
  | { status: 'failed'; methodID?: string };

export interface RenewProviderAccountOptions {
  exchange?: LoginExchange;
  userAgent?: string;
}

const ISSUER = 'https://auth.openai.com';
const LEGACY_CLIENT_ID = 'app_EMoamEEZ73f0CkXaXp7hrann';
const TOKEN_SHARING_RESOURCE = 'https://api.openai.com/v1';
const TOKEN_SHARING_METHOD = 'chatgpt-token-sharing';
const LEGACY_METHODS = new Set(['chatgpt-browser', 'chatgpt-headless']);
const DEFAULT_LIFETIME_S = 3600;
const EXCHANGE_TIMEOUT_MS = 30_000;
const MAX_ANSWER_BYTES = 64 * 1024;

const tokenAnswerSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1),
  expires_in: z.number().positive().optional(),
  id_token: z.string().optional(),
  scope: z.string().optional(),
});
const tokenSharingMetadataSchema = z.object({ clientID: z.string().min(1), scopes: z.array(z.string()).optional() });
const claimsSchema = z.object({
  chatgpt_account_id: z.string().optional(),
  'https://api.openai.com/auth': z.object({ chatgpt_account_id: z.string().optional() }).optional(),
  organizations: z.array(z.object({ id: z.string() })).optional(),
});

const accountIdOf = (token: string | undefined) => {
  const part = token?.split('.')[1];
  if (!part) return undefined;
  let claims;
  try {
    claims = claimsSchema.safeParse(JSON.parse(Buffer.from(part, 'base64url').toString('utf8')));
  } catch {
    return undefined;
  }
  if (!claims.success) return undefined;
  return claims.data.chatgpt_account_id ?? claims.data['https://api.openai.com/auth']?.chatgpt_account_id ?? claims.data.organizations?.[0]?.id;
};

export function exchangeRequestOf(login: LoginExchangeInput): { url: string; body: Record<string, string> } | null {
  if (login.methodID === TOKEN_SHARING_METHOD) {
    const metadata = tokenSharingMetadataSchema.safeParse(login.metadata);
    if (!metadata.success) return null;
    return {
      url: `${ISSUER}/api/accounts/oauth/token`,
      body: { grant_type: 'refresh_token', client_id: metadata.data.clientID, refresh_token: login.refresh, resource: TOKEN_SHARING_RESOURCE },
    };
  }
  if (LEGACY_METHODS.has(login.methodID)) {
    return { url: `${ISSUER}/oauth/token`, body: { grant_type: 'refresh_token', refresh_token: login.refresh, client_id: LEGACY_CLIENT_ID } };
  }
  return null;
}

export function exchangedLoginOf(login: LoginExchangeInput, answer: z.infer<typeof tokenAnswerSchema>, now: number): ExchangedLogin {
  const value = { access: answer.access_token, refresh: answer.refresh_token, expires: now + (answer.expires_in ?? DEFAULT_LIFETIME_S) * 1000 };
  if (login.methodID === TOKEN_SHARING_METHOD) {
    const metadata = tokenSharingMetadataSchema.parse(login.metadata);
    const scopes = answer.scope?.split(' ').filter(Boolean) ?? metadata.scopes ?? [];
    return { ...value, metadata: { ...login.metadata, clientID: metadata.clientID, scopes } };
  }
  const accountID = accountIdOf(answer.id_token) ?? accountIdOf(answer.access_token);
  return { ...value, metadata: accountID ? { ...login.metadata, accountID } : login.metadata };
}

export function createLoginExchange({ fetch = globalThis.fetch, now = Date.now, userAgent = 'OpenChamber' }: LoginExchangeOptions = {}): LoginExchange {
  return async (login: LoginExchangeInput) => {
    const request = exchangeRequestOf(login);
    if (!request) throw new Error(`The ${login.methodID} login cannot be renewed by OpenChamber`);
    const response = await fetch(request.url, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': userAgent, accept: 'application/json' },
      body: new URLSearchParams(request.body).toString(),
      signal: AbortSignal.timeout(EXCHANGE_TIMEOUT_MS),
    });
    if (!response.ok) {
      const error: Error & { code?: string } = new Error(`The login issuer answered ${response.status}`);
      if (response.status >= 400 && response.status < 500 && response.status !== 408 && response.status !== 429) {
        error.code = 'login_refused';
      }
      throw error;
    }
    const text = await response.text();
    if (text.length > MAX_ANSWER_BYTES) throw new Error('The login issuer answered with too large a body');
    let parsed;
    try {
      parsed = tokenAnswerSchema.safeParse(JSON.parse(text));
    } catch {
      parsed = { success: false } satisfies { success: false };
    }
    if (!parsed.success) throw new Error('The login issuer did not answer with tokens');
    return exchangedLoginOf(login, parsed.data, now());
  };
}

const errorCodeSchema = z.object({ code: z.string() });

const pendingAccountRenewals = new Map<string, Promise<AccountRenewResult>>();

export function renewProviderAccount(
  credentialID: string,
  options: RenewProviderAccountOptions = {},
): Promise<AccountRenewResult> {
  const existing = pendingAccountRenewals.get(credentialID);
  if (existing) return existing;

  const run = (async (): Promise<AccountRenewResult> => {
    const stored = await getStoredCredential(credentialID);
    if (!stored) return { status: 'not_found' };

    if (!exchangeRequestOf({ methodID: stored.methodID, refresh: stored.refresh || 'check', metadata: stored.metadata })) {
      return { status: 'unsupported', methodID: stored.methodID };
    }

    if (!stored.refresh || stored.refresh.trim().length === 0) {
      return { status: 'needs_signin', methodID: stored.methodID };
    }

    const exchange = options.exchange ?? createLoginExchange(options.userAgent !== undefined ? { userAgent: options.userAgent } : {});
    try {
      const renewed = await renewStoredCredential(credentialID, exchange);
      if (!renewed) return { status: 'not_found' };
      return {
        status: 'renewed',
        credentialID: renewed.credentialID,
        expires: renewed.login.expires,
        methodID: renewed.login.methodID,
      };
    } catch (error) {
      if (errorCodeSchema.safeParse(error).data?.code === 'login_refused') {
        return { status: 'needs_signin', methodID: stored.methodID };
      }
      return { status: 'failed', methodID: stored.methodID };
    }
  })().finally(() => {
    pendingAccountRenewals.delete(credentialID);
  });

  pendingAccountRenewals.set(credentialID, run);
  return run;
}

import { accountRelayOrigin } from '@openchamber/account-core';
import { z } from 'zod';

import { isCapacitorApp } from '@/lib/platform';
import { buildEnv } from '@/lib/buildEnv';

const SWITCH_KEY = 'openchamber.accountApiUrl';
const OFF = 'off';
const ACCOUNT_HOST_SUFFIX = '.openchamber.dev';

const builtUrl = z.string().url().safeParse(buildEnv.OPENCHAMBER_ACCOUNT_API_URL);
const builtRelay = z.string().url().safeParse(buildEnv.OPENCHAMBER_ACCOUNT_RELAY_URL);

export const accountApiOriginOf = (value: string): string | null => {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return null;
  const host = parsed.hostname.toLowerCase();
  return host === ACCOUNT_HOST_SUFFIX.slice(1) || host.endsWith(ACCOUNT_HOST_SUFFIX) ? parsed.origin : null;
};

const stored = (): string | null => {
  try {
    return window.localStorage.getItem(SWITCH_KEY);
  } catch {
    return null;
  }
};

const linkedRelayOf = (apiUrl: string, relayUrl: string): string | null => {
  const relay = accountApiOriginOf(relayUrl);
  const productionRelay = accountRelayOrigin(apiUrl);
  return productionRelay && relay !== productionRelay ? null : relay;
};

const phoneAccountEndpoints = () => {
  const [api, relay] = stored()?.split('\n') ?? [];
  if (api === OFF) return null;
  const switched = api ? accountApiOriginOf(api) : null;
  if (switched) {
    return { api: switched, relay: relay ? linkedRelayOf(switched, relay) : accountRelayOrigin(switched) };
  }
  return builtUrl.success ? { api: builtUrl.data, relay: builtRelay.success ? builtRelay.data : null } : null;
};

export const phoneAccountApiUrl = (): string | null => phoneAccountEndpoints()?.api ?? null;

export const phoneAccountRelayUrl = (apiUrl: string): string | null => {
  const endpoints = phoneAccountEndpoints();
  return endpoints?.api === apiUrl ? endpoints.relay : null;
};

export const phoneAccountsOn = (): boolean => isCapacitorApp() && phoneAccountApiUrl() !== null;

export const setPhoneAccountSwitch = (apiUrl: string | null, relayUrl: string | null = null): boolean => {
  const origin = apiUrl === null ? OFF : accountApiOriginOf(apiUrl);
  if (!origin) return false;
  const relay = apiUrl && relayUrl !== null ? linkedRelayOf(origin, relayUrl) : null;
  if (apiUrl && relayUrl !== null && !relay) return false;
  const value = relay ? `${origin}\n${relay}` : origin;
  if (stored() === value) return false;
  try {
    window.localStorage.setItem(SWITCH_KEY, value);
    return true;
  } catch {
    return false;
  }
};

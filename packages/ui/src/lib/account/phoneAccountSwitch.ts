import { z } from 'zod';

import { isCapacitorApp } from '@/lib/platform';

const SWITCH_KEY = 'openchamber.accountApiUrl';
const OFF = 'off';
const ACCOUNT_HOST_SUFFIX = '.openchamber.dev';

const builtUrl = z.string().url().safeParse(import.meta.env.OPENCHAMBER_ACCOUNT_API_URL);

export const accountApiOriginOf = (value: string): string | null => {
  const parsed = URL.parse(value);
  if (!parsed || parsed.protocol !== 'https:' || parsed.username || parsed.password) return null;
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

export const phoneAccountApiUrl = (): string | null => {
  const value = stored();
  if (value === OFF) return null;
  const switched = value ? accountApiOriginOf(value) : null;
  return switched ?? (builtUrl.success ? builtUrl.data : null);
};

export const phoneAccountsOn = (): boolean => isCapacitorApp() && phoneAccountApiUrl() !== null;

export const setPhoneAccountSwitch = (apiUrl: string | null): boolean => {
  const origin = apiUrl === null ? OFF : accountApiOriginOf(apiUrl);
  if (!origin || stored() === origin) return false;
  try {
    window.localStorage.setItem(SWITCH_KEY, origin);
    return true;
  } catch {
    return false;
  }
};

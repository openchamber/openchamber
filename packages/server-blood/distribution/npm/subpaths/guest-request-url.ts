import { isGuestRequestPath } from '@openchamber/sdk';
import { isString } from './lib/guests/input-guards.js';
import type * as API from '../contracts/lib/guests/request.js';

export const joinGuestRequestUrl: typeof API.joinGuestRequestUrl = (origin, path, query) => {
  if (!isGuestRequestPath(path)) return null;
  let url: URL;
  try { url = new URL(path, `${origin}/`); }
  catch { return null; }
  if (url.origin !== origin) return null;
  for (const [key, value] of Object.entries(query ?? {})) {
    if (!isString(value)) return null;
    url.searchParams.set(key, value);
  }
  return url;
};

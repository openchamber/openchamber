import { binding } from '../../native.js';
import { pinnedRelayUrl } from '../../relay-url.js';
import { isEnterpriseMode } from '../enterprise-mode.js';
import { relayHttpBase, resolveShareRelayBase } from './relay-client.js';
import type * as Links from '../../../contracts/lib/share-pages/received-link.js';

export const PUBLIC_SHARE_ORIGIN = 'https://share.openchamber.dev';
const bases = binding<(restricted: boolean, base: string | null, origin: string) => string[]>('account.receiveBases');
const parse = binding<(url: URL, allowed: string[]) => ReturnType<typeof Links.parseShareLink> | null | false>('account.shareLink');
export const allowedReceiveBases: typeof Links.allowedReceiveBases = settings => {
  if (!isEnterpriseMode()) return bases(false, resolveShareRelayBase(settings), PUBLIC_SHARE_ORIGIN);
  const pinned = pinnedRelayUrl();
  return bases(true, pinned === null ? null : relayHttpBase(pinned), PUBLIC_SHARE_ORIGIN);
};
export class ShareLinkError extends Error {
  code: Links.ShareLinkError['code'];
  constructor(message: string, code: Links.ShareLinkError['code']) {
    super(message);
    this.name = 'ShareLinkError';
    this.code = code;
  }
}
export const parseShareLink: typeof Links.parseShareLink = (raw, allowed) => {
  let url;
  try { url = new URL(String(raw ?? '').trim()); }
  catch { throw new ShareLinkError('This is not a share link', 'invalid_link'); }
  const parsed = parse(url, allowed);
  if (parsed === null) throw new ShareLinkError('This is not a share link', 'invalid_link');
  if (!parsed) throw new ShareLinkError('Links from this address are not opened here', 'link_not_allowed');
  return parsed;
};

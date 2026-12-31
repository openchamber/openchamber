import { binding } from '../../native.js';
import type * as Html from '../../../contracts/lib/guests/html-tokens.js';

const urls = binding<{
  (html: string, script: boolean): string[];
  (html: string, script: false, token: string): string;
}>('spaces.guestUrls');
export const parseGuestUrlToken: typeof Html.parseGuestUrlToken = value => {
  const first = Array.isArray(value) ? value[0] : value;
  return first == null ? '' : `${first}`;
};
export const listRelativeGuestScriptHrefs = (html: string) => urls(html, true);
export const listRelativeGuestAssetHrefs = (html: string) => urls(html, false);
export const injectGuestAssetTokens = (html: string, token: string) => urls(html, false, token);
export const resolveGuestHtmlRelativePath = binding<typeof Html.resolveGuestHtmlRelativePath>('spaces.guestPath');

import { guestFramePolicy } from '@openchamber/sdk';

import { inlineRelayHtmlDocument, toDataUrl, type LoadInlineAsset } from '@/lib/relay/inline-document';
import { guestAssetBridgeScript } from './frame-assets';

const DOCUMENT_ORIGIN = 'https://extension.invalid';

export { toDataUrl };

export const loadRelayGuestDocument = async (
  guestId: string,
  entry: string,
  load: LoadInlineAsset,
  origins: readonly string[] = [],
): Promise<string> => {
  const prefix = `/api/guests/${guestId}/`;
  return inlineRelayHtmlDocument({
    origin: DOCUMENT_ORIGIN,
    prefix,
    entry,
    load,
    csp: guestFramePolicy(null, origins),
    guestAssetBridge: guestAssetBridgeScript(prefix),
    strictSubresources: true,
  });
};

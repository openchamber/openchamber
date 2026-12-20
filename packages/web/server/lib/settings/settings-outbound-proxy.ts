import { outboundProxyUrlSchema } from '../outbound-proxy.js';
import type { SanitizedSettings, SettingsDocument } from './settings-helpers.js';

export const sanitizeOutboundProxySettings = (candidate: SettingsDocument, result: SanitizedSettings) => {
  const outboundProxyUrl = outboundProxyUrlSchema.safeParse(candidate.outboundProxyUrl).data;
  if (outboundProxyUrl !== undefined) result.outboundProxyUrl = outboundProxyUrl;
};

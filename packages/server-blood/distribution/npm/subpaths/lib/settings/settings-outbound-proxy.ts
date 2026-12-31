import { outboundProxyUrlSchema } from '../outbound-proxy.js';

export function sanitizeOutboundProxySettings(input: { outboundProxyUrl?: unknown }, result: { outboundProxyUrl?: string }) {
  const parsed = outboundProxyUrlSchema.safeParse(input.outboundProxyUrl);
  if (parsed.success && parsed.data !== undefined) result.outboundProxyUrl = parsed.data;
}

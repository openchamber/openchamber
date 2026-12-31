import { applyOutboundProxyFromEnv, outboundProxyUrlSchema, setOutboundProxyUrl } from './outbound-proxy.js';

export function applyOutboundProxySetting(value: unknown) {
  const parsed = outboundProxyUrlSchema.safeParse(value);
  setOutboundProxyUrl(parsed.data);
}

export async function applyOutboundProxyAtStartup(read: () => Promise<{ outboundProxyUrl?: unknown }>) {
  applyOutboundProxyFromEnv();
  try {
    const saved = await read();
    applyOutboundProxySetting(saved.outboundProxyUrl);
  } catch {
    applyOutboundProxySetting(undefined);
    console.warn('Could not read the saved outbound proxy. The launch proxy is unchanged.');
  }
}

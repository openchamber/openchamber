import { applyOutboundProxyFromEnv, outboundProxyUrlSchema, setOutboundProxyUrl } from './outbound-proxy.js';
import type { SettingsDocument } from './settings/settings-helpers.js';

export const applyOutboundProxySetting = (value: SettingsDocument[string]) => {
  setOutboundProxyUrl(outboundProxyUrlSchema.safeParse(value).data);
};

export const applyOutboundProxyAtStartup = async (readSettings: () => Promise<SettingsDocument>) => {
  applyOutboundProxyFromEnv();
  try {
    applyOutboundProxySetting((await readSettings()).outboundProxyUrl);
  } catch {
    applyOutboundProxySetting(undefined);
    console.warn('Could not read the saved outbound proxy. The launch proxy is unchanged.');
  }
};

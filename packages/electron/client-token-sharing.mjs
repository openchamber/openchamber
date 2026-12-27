import { normalizeHostUrl, sanitizeClientTokenForStorage } from './desktop-hosts-storage.mjs';

const CLIENT_TOKEN_RENEWED_EVENT = 'openchamber:client-token-renewed';

const originOf = (url) => {
  const normalized = normalizeHostUrl(url);
  return normalized ? new URL(normalized).origin : null;
};

export const createClientTokenSharing = ({ readLocalServer, readHostsConfig, writeHostsConfig, appWindows, emitToWindow }) => {
  const savedTokens = () => {
    const local = readLocalServer();
    return [
      { owner: 'local', url: local.url, clientToken: sanitizeClientTokenForStorage(local.clientToken) },
      ...readHostsConfig().hosts.map((host) => ({ owner: `host:${host.id}`, url: host.apiUrl || host.url, clientToken: sanitizeClientTokenForStorage(host.clientToken) })),
    ];
  };

  const writeHostsConfigAndShare = async (args, senderWindow) => {
    const input = args.input || args.config || {};
    const renewedServer = normalizeHostUrl(input.renewedClientTokenServer);
    const issued = sanitizeClientTokenForStorage(input.renewedClientToken);
    if (!renewedServer || !issued) {
      await writeHostsConfig(input);
      return { input, config: readHostsConfig() };
    }
    const before = new Map(savedTokens().map(({ owner, clientToken }) => [owner, clientToken]));
    await writeHostsConfig(input);
    const after = savedTokens();
    for (const { owner, url, clientToken } of after) {
      if (clientToken !== issued || before.get(owner) === issued) continue;
      const apiBaseUrl = normalizeHostUrl(url) || renewedServer;
      const isShared = after.some((other) => originOf(other.url) === originOf(apiBaseUrl) && other.clientToken !== issued);
      for (const browserWindow of appWindows()) {
        if (browserWindow !== senderWindow) emitToWindow(browserWindow, CLIENT_TOKEN_RENEWED_EVENT, { apiBaseUrl, clientToken, owner, isShared });
      }
    }
    return { input, config: readHostsConfig() };
  };

  return { writeHostsConfig: writeHostsConfigAndShare };
};

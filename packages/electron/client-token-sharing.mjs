import { normalizeHostUrl, sanitizeClientTokenForStorage } from './desktop-hosts-storage.mjs';

const CLIENT_TOKEN_RENEWED_EVENT = 'openchamber:client-token-renewed';

export const createClientTokenSharing = ({ readLocalServer, readHostsConfig, writeHostsConfig, appWindows, emitToWindow }) => {
  const storedToken = (apiBaseUrl) => {
    const { url, clientToken } = readLocalServer();
    if (normalizeHostUrl(url) === apiBaseUrl) return sanitizeClientTokenForStorage(clientToken);
    const host = readHostsConfig().hosts.find((entry) => normalizeHostUrl(entry.apiUrl || entry.url) === apiBaseUrl);
    return sanitizeClientTokenForStorage(host?.clientToken);
  };

  const writeHostsConfigAndShare = async (args, senderWindow) => {
    const input = args.input || args.config || {};
    const renewedServer = normalizeHostUrl(input.renewedClientTokenServer);
    const previousToken = renewedServer ? storedToken(renewedServer) : null;
    await writeHostsConfig(input);
    const clientToken = renewedServer ? storedToken(renewedServer) : null;
    if (clientToken && clientToken !== previousToken) {
      for (const browserWindow of appWindows()) {
        if (browserWindow !== senderWindow) emitToWindow(browserWindow, CLIENT_TOKEN_RENEWED_EVENT, { apiBaseUrl: renewedServer, clientToken });
      }
    }
    return { input, config: readHostsConfig() };
  };

  return { writeHostsConfig: writeHostsConfigAndShare };
};

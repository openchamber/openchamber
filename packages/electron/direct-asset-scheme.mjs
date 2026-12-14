export const DIRECT_ASSET_SCHEME = 'openchamber-direct';

const ASSET_TOKEN_PATTERN = /^[a-f0-9]{48}$/;

export const directAssetUrl = (token) => `${DIRECT_ASSET_SCHEME}://asset/${token}`;

export const directAssetToken = (rawUrl) => {
  try {
    const url = new URL(String(rawUrl));
    if (url.protocol !== `${DIRECT_ASSET_SCHEME}:` || url.hostname !== 'asset') return null;
    const token = url.pathname.replace(/^\/+/, '');
    return ASSET_TOKEN_PATTERN.test(token) ? token : null;
  } catch {
    return null;
  }
};

export const installDirectAssetProtocol = (appSession, directSessions) => {
  const appProtocol = appSession?.protocol;
  if (!appProtocol?.handle) return;
  if (appProtocol.isProtocolHandled?.(DIRECT_ASSET_SCHEME) === true) return;
  appProtocol.handle(DIRECT_ASSET_SCHEME, (request) => directSessions.handleAssetRequest(request));
};

export const DIRECT_ASSET_SCHEME_PRIVILEGES = Object.freeze({
  scheme: DIRECT_ASSET_SCHEME,
  privileges: Object.freeze({
    standard: true,
    secure: true,
    supportFetchAPI: true,
    stream: true,
    corsEnabled: true,
  }),
});

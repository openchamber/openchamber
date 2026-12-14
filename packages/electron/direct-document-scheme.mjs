export const DIRECT_DOCUMENT_SCHEME = 'openchamber-direct-document';

const TOKEN_PATTERN = /^[a-f0-9]{48}$/;

export const directDocumentOrigin = (token) => `${DIRECT_DOCUMENT_SCHEME}://${token}`;

export const directDocumentUrl = (token, pathname = '/') => {
  const suffix = String(pathname || '/');
  return `${directDocumentOrigin(token)}${suffix.startsWith('/') ? suffix : `/${suffix}`}`;
};

export const parseDirectDocumentUrl = (rawUrl) => {
  try {
    const url = new URL(String(rawUrl));
    if (url.protocol !== `${DIRECT_DOCUMENT_SCHEME}:`) return null;
    if (!TOKEN_PATTERN.test(url.hostname)) return null;
    return { token: url.hostname, pathname: url.pathname, search: url.search };
  } catch {
    return null;
  }
};

export const installDirectDocumentProtocol = (appSession, handler) => {
  const appProtocol = appSession?.protocol;
  if (!appProtocol?.handle) return;
  if (appProtocol.isProtocolHandled?.(DIRECT_DOCUMENT_SCHEME) === true) return;
  appProtocol.handle(DIRECT_DOCUMENT_SCHEME, (request) => handler(request));
};

export const DIRECT_DOCUMENT_SCHEME_PRIVILEGES = Object.freeze({
  scheme: DIRECT_DOCUMENT_SCHEME,
  privileges: Object.freeze({
    standard: true,
    secure: true,
    supportFetchAPI: true,
    corsEnabled: true,
    stream: true,
  }),
});

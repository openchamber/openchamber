import { isIP } from 'node:net';

const LOOPBACK_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);
const CLIPBOARD_READ_HOSTNAME = 'localhost';
const CLIPBOARD_WRITE_PERMISSION = 'clipboard-sanitized-write';
const CLIPBOARD_READ_PERMISSION = 'clipboard-read';

const isLocalhostHttpUrl = (url) => {
  try {
    const parsed = new URL(url);
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:')
      && parsed.hostname.toLowerCase() === CLIPBOARD_READ_HOSTNAME;
  } catch {
    return false;
  }
};

export const shouldAllowBrowserPanelPermission = ({ permission, requestingUrl, isFocused }) => {
  if (!isFocused) return false;
  if (permission === CLIPBOARD_WRITE_PERMISSION) return true;
  if (permission === CLIPBOARD_READ_PERMISSION) return isLocalhostHttpUrl(requestingUrl);
  return false;
};

export const browserPanelPermissionAuditDetails = ({ permission }) => ({ permission });

const isCameraRequest = (permission, details) => (
  permission === 'media' && (details?.mediaTypes?.includes('video') === true || details?.mediaType === 'video')
);

export const keepCameraFromAppWindows = ({ session, log }) => {
  session.setPermissionRequestHandler((contents, permission, callback, details) => {
    if (isCameraRequest(permission, details)) log.info('[electron] app window denied a camera request');
    callback(!isCameraRequest(permission, details));
  });
  session.setPermissionCheckHandler((contents, permission, requestingOrigin, details) => !isCameraRequest(permission, details));
};

export const shouldAllowBrowserPanelCertificateError = ({ url, error }) => {
  if (error !== 'net::ERR_CERT_AUTHORITY_INVALID') return false;

  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && LOOPBACK_HOSTNAMES.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
};

const OVERRIDABLE_CERTIFICATE_ERRORS = new Set([
  'net::ERR_CERT_AUTHORITY_INVALID',
  'net::ERR_CERT_COMMON_NAME_INVALID',
  'net::ERR_CERT_DATE_INVALID',
]);
const LOCAL_HOST_SUFFIXES = ['.localhost', '.local', '.home.arpa', '.internal', '.lan', '.test'];

const isCertificateExceptionHost = (hostname) => {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  const address = host.startsWith('[') ? host.slice(1, -1) : host;
  return Boolean(host) && (isIP(address) !== 0 || !host.includes('.') || LOCAL_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix)));
};

export const browserPanelCertificateException = ({ url, error, fingerprint }) => {
  if (!OVERRIDABLE_CERTIFICATE_ERRORS.has(error) || !fingerprint) return null;
  try {
    const { protocol, hostname, port } = new URL(url);
    if (protocol !== 'https:' || !isCertificateExceptionHost(hostname)) return null;
    const site = `${hostname}:${port || '443'}`;
    return { site, key: JSON.stringify([site, fingerprint]) };
  } catch {
    return null;
  }
};

const isHttpUrl = (url) => {
  try {
    const { protocol } = new URL(url);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
};

export const browserPanelWindowOpenTarget = ({ url, disposition, hasPostBody, agentActing = false }) => {
  if (!isHttpUrl(url)) return 'deny';
  if (disposition === 'new-window') return agentActing && !hasPostBody ? 'agent-tab' : 'popup';
  if (hasPostBody) return 'in-place';
  if (disposition === 'foreground-tab') return 'tab';
  if (disposition === 'background-tab') return 'background-tab';
  return 'in-place';
};

export const plainChromeUserAgent = (userAgent) => String(userAgent || '')
  .replace(/\s(?:Electron|OpenChamber)\/\S+/gi, '')
  .replace(/\s{2,}/g, ' ')
  .trim();

// external: https://developers.googleblog.com/2020/08/guidance-for-our-effort-to-block-less-secure-browser-and-apps.html Google sign-in rejects an embedded browser that sends another browser's user agent, so its hosts get the Electron token back.
const GOOGLE_SIGN_IN_URLS = ['https://accounts.google.com/*', 'https://accounts.youtube.com/*'];

export const electronUserAgent = (userAgent, electronVersion) => plainChromeUserAgent(userAgent)
  .replace(/\sSafari\//, ` Electron/${electronVersion} Safari/`);

export const applyBrowserPanelUserAgent = (panelSession, electronVersion) => {
  const userAgent = plainChromeUserAgent(panelSession.getUserAgent());
  panelSession.setUserAgent(userAgent);
  const signInUserAgent = electronUserAgent(userAgent, electronVersion);
  panelSession.webRequest.onBeforeSendHeaders({ urls: GOOGLE_SIGN_IN_URLS }, (details, callback) => {
    const requestHeaders = Object.fromEntries(Object.entries(details.requestHeaders)
      .filter(([name]) => name.toLowerCase() !== 'user-agent'));
    callback({ requestHeaders: { ...requestHeaders, 'User-Agent': signInUserAgent } });
  });
};

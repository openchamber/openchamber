import { isIP } from 'node:net';

const LOOPBACK_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);
const CLIPBOARD_READ_HOSTNAME = 'localhost';
const CLIPBOARD_WRITE_PERMISSION = 'clipboard-sanitized-write';
const CLIPBOARD_READ_PERMISSION = 'clipboard-read';

export const resolveBrowserPanelContents = (rawId, lookupContents, isPanelSession) => {
  const id = Number.isFinite(rawId) ? Math.trunc(rawId) : null;
  if (id === null || id < 0) throw new Error('webContentsId is required');
  const target = lookupContents(id);
  if (!target || target.isDestroyed()) throw new Error('WebContents not found');
  if (!isPanelSession(target.session)) {
    throw new Error('That view is not a browser panel page');
  }
  return target;
};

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

// external: https://www.rfc-editor.org/rfc/rfc6797#section-8.1.1 HSTS never applies to an IP literal, and Electron does not say whether a DNS name enforces HSTS, so only IP literals can be trusted.
const isCertificateExceptionHost = (hostname) => isIP(hostname.startsWith('[') ? hostname.slice(1, -1) : hostname) !== 0;

export const browserPanelCertificateExceptionSite = ({ url, error }) => {
  if (!OVERRIDABLE_CERTIFICATE_ERRORS.has(error)) return null;
  try {
    const { protocol, hostname, port } = new URL(url);
    if (protocol !== 'https:' || !isCertificateExceptionHost(hostname)) return null;
    return `${hostname}:${port || '443'}`;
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
  if (disposition === 'foreground-tab') return agentActing ? 'agent-tab' : 'tab';
  if (disposition === 'background-tab') return agentActing ? 'agent-tab' : 'background-tab';
  return 'in-place';
};

const GOOGLE_SIGN_IN_HOSTS = new Set(['accounts.google.com', 'accounts.youtube.com']);
const CHROME_VERSION = /(?:^|Chrome\/)(\d+)\.(\d+)\.(\d+)\.(\d+)(?:\s|$)/;

export const parseChromeVersion = (userAgent) => {
  const match = String(userAgent || '').match(CHROME_VERSION);
  if (!match) return null;
  return { major: match[1], full: `${match[1]}.${match[2]}.${match[3]}.${match[4]}` };
};

export const plainChromeUserAgent = (userAgent) => String(userAgent || '')
  .replace(/\s(?:Electron|OpenChamber)\/\S+/gi, '')
  .replace(/Chrome\/(\d+)\.[\d.]+/g, 'Chrome/$1.0.0.0')
  .replace(/\s{2,}/g, ' ')
  .trim();

const chromeClientHintPlatform = (platform = process.platform) => {
  if (platform === 'darwin') return 'macOS';
  if (platform === 'win32') return 'Windows';
  return 'Linux';
};

export const chromeUserAgentMetadata = ({
  userAgent = '',
  chromeVersion = '',
  platform = process.platform,
  arch = process.arch,
  platformVersion = '',
} = {}) => {
  const parsed = parseChromeVersion(chromeVersion) || parseChromeVersion(userAgent);
  const major = parsed?.major ?? '0';
  const full = parsed?.full ?? `${major}.0.0.0`;
  const seed = Number.parseInt(major, 10) || 0;
  const greaseChars = [' ', '(', ':', '-', '.', '/', ')', ';', '=', '?', '_'];
  const greaseVersions = ['8', '99', '24'];
  const greaseBrand = `Not${greaseChars[seed % greaseChars.length]}A${greaseChars[(seed + 1) % greaseChars.length]}Brand`;
  const greaseVersion = greaseVersions[seed % greaseVersions.length];
  const brandOrders = [
    [0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0],
  ];
  const brandOrder = brandOrders[seed % brandOrders.length];
  const majorBrands = [
    { brand: greaseBrand, version: greaseVersion },
    { brand: 'Chromium', version: major },
    { brand: 'Google Chrome', version: major },
  ];
  const fullBrands = [
    { brand: greaseBrand, version: `${greaseVersion}.0.0.0` },
    { brand: 'Chromium', version: full },
    { brand: 'Google Chrome', version: full },
  ];
  const shuffledMajorBrands = new Array(3);
  const shuffledFullBrands = new Array(3);
  for (let index = 0; index < brandOrder.length; index += 1) {
    shuffledMajorBrands[brandOrder[index]] = majorBrands[index];
    shuffledFullBrands[brandOrder[index]] = fullBrands[index];
  }
  return {
    brands: shuffledMajorBrands,
    fullVersionList: shuffledFullBrands,
    platform: chromeClientHintPlatform(platform),
    platformVersion: platformVersion || '0.0.0',
    architecture: arch === 'arm64' || arch === 'arm' ? 'arm' : 'x86',
    model: '',
    mobile: false,
    bitness: arch === 'ia32' || arch === 'arm' ? '32' : '64',
    wow64: false,
  };
};

export const chromeUserAgentOverride = (options) => ({
  userAgent: plainChromeUserAgent(options.userAgent),
  userAgentMetadata: chromeUserAgentMetadata(options),
});

export const chromeClientHintHeaders = (options) => {
  const metadata = chromeUserAgentMetadata(options);
  return {
    'sec-ch-ua': metadata.brands.map((entry) => `"${entry.brand}";v="${entry.version}"`).join(', '),
    'sec-ch-ua-mobile': metadata.mobile ? '?1' : '?0',
    'sec-ch-ua-platform': `"${metadata.platform}"`,
  };
};

const setHeader = (headers, name, value) => {
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === name.toLowerCase()) delete headers[key];
  }
  headers[name] = value;
};

const removeHeader = (headers, name) => {
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === name) delete headers[key];
  }
};

const CLIENT_HINT_HEADERS = ['sec-ch-ua', 'sec-ch-ua-mobile', 'sec-ch-ua-platform'];

// external: https://wicg.github.io/ua-client-hints/#security-privacy Chrome sends client hints only to secure contexts: https and loopback hosts.
const sendsClientHints = (url) => {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:') return true;
    return parsed.protocol === 'http:' && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
  } catch {
    return false;
  }
};

const isBrowserPanelGoogleSignInUrl = (url) => {
  try {
    return GOOGLE_SIGN_IN_HOSTS.has(new URL(url).hostname);
  } catch {
    return false;
  }
};

// external: https://developers.googleblog.com/2020/08/guidance-for-our-effort-to-block-less-secure-browser-and-apps.html Google sign-in rejects an embedded browser that sends another browser's user agent, so its hosts get the Electron token back.
export const electronUserAgent = (userAgent, electronVersion) => plainChromeUserAgent(userAgent)
  .replace(/\sSafari\//, ` Electron/${electronVersion} Safari/`);

export const browserPanelEmulationOverride = ({ url, userAgent, electronVersion, chromeVersion, platform, arch, platformVersion }) => {
  if (isBrowserPanelGoogleSignInUrl(url)) {
    return { userAgent: electronUserAgent(plainChromeUserAgent(userAgent), electronVersion) };
  }
  return chromeUserAgentOverride({ userAgent, chromeVersion, platform, arch, platformVersion });
};

export const browserPanelUserAgentOptions = (app) => ({
  acceptLanguages: [...new Set([
    app?.getLocale?.(),
    ...(app?.getPreferredSystemLanguages?.() ?? []),
  ].filter(Boolean))],
  chromeVersion: process.versions.chrome,
  platform: process.platform,
  arch: process.arch,
  platformVersion: process.getSystemVersion?.() ?? '',
});

export const applyBrowserPanelUserAgent = (panelSession, electronVersion, options = {}) => {
  const sessionAgent = panelSession.getUserAgent();
  const userAgent = plainChromeUserAgent(sessionAgent);
  const acceptLanguages = Array.isArray(options.acceptLanguages)
    ? options.acceptLanguages.filter(Boolean).join(',')
    : '';
  if (acceptLanguages) panelSession.setUserAgent(userAgent, acceptLanguages);
  else panelSession.setUserAgent(userAgent);

  const hints = chromeClientHintHeaders({
    userAgent: sessionAgent,
    chromeVersion: options.chromeVersion,
    platform: options.platform,
    arch: options.arch,
    platformVersion: options.platformVersion,
  });
  const signInUserAgent = electronUserAgent(userAgent, electronVersion);
  panelSession.webRequest.onBeforeSendHeaders({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
    const requestHeaders = { ...details.requestHeaders };
    if (isBrowserPanelGoogleSignInUrl(details.url)) {
      for (const name of CLIENT_HINT_HEADERS) removeHeader(requestHeaders, name);
      setHeader(requestHeaders, 'User-Agent', signInUserAgent);
      callback({ requestHeaders });
      return;
    }
    setHeader(requestHeaders, 'User-Agent', userAgent);
    if (sendsClientHints(details.url)) {
      for (const [name, value] of Object.entries(hints)) setHeader(requestHeaders, name, value);
    }
    callback({ requestHeaders });
  });
};

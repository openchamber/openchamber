export const GUEST_URL_SCHEMES_MAX = 8;

const URL_SCHEME = /^[a-z][a-z0-9+.-]{1,31}$/;

export const RESERVED_URL_SCHEMES: readonly string[] = [
  'http', 'https', 'mailto', 'tel', 'sms', 'callto', 'cid', 'xmpp', 'irc', 'news', 'nntp', 'feed', 'webcal',
  'javascript', 'data', 'vbscript', 'blob', 'filesystem', 'about',
  'chrome', 'chrome-extension', 'devtools', 'moz-extension', 'ms-browser-extension',
  'file',
  'ws', 'wss', 'ftp', 'ftps', 'smb', 'cifs',
  'intent',
  'ms-msdt', 'ms-officecmd', 'search-ms', 'search', 'shell',
  'openchamber', 'openchamber-ui', 'capacitor',
];

export const isAppUrlScheme = (scheme: string): boolean => URL_SCHEME.test(scheme) && !RESERVED_URL_SCHEMES.includes(scheme);

const APPROVABLE_HOSTNAME = /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/;
export const isApprovableOrigin = (value: string): boolean => {
  if (!isHttpsOrigin(value)) return false;
  return APPROVABLE_HOSTNAME.test(new URL(value).hostname);
};

export const isHttpsOrigin = (value: string): boolean => {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:'
      && parsed.username === ''
      && parsed.password === ''
      && parsed.pathname === '/'
      && parsed.search === ''
      && parsed.hash === ''
      && value === parsed.origin;
  } catch {
    return false;
  }
};

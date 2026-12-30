const UI_PROTOCOL = 'openchamber-ui';

export const senderUrlOf = (sender) => {
  if (!sender) return '';
  if (typeof sender.url === 'string' && sender.url) return sender.url;
  if (typeof sender.getURL === 'function') return sender.getURL();
  return '';
};

export const isLocalSenderUrl = (raw, {
  localOrigin = '',
  sidecarUrl = '',
  isDev = false,
  hmrUiOrigin = '',
} = {}) => {
  if (!raw) return false;
  try {
    const url = new URL(raw);
    if (url.protocol === `${UI_PROTOCOL}:` && url.hostname === 'app') return true;
    if (isDev && hmrUiOrigin && url.origin === hmrUiOrigin) return true;
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
    for (const allowedRaw of [localOrigin, sidecarUrl]) {
      if (!allowedRaw) continue;
      try {
        if (new URL(allowedRaw).origin === url.origin) return true;
      } catch {
        // An invalid configured origin cannot match anything.
      }
    }
    return false;
  } catch {
    return false;
  }
};

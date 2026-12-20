export const INSTALL_LINK_TYPES = new Set(['extensions', 'themes']);

export const installLinkEvent = (type) => (type === 'themes' ? 'openchamber:install-theme' : 'openchamber:install-extension');

export const installLinkUrl = (link) => {
  if (link.value !== 'install') return null;
  try {
    const url = new URL(new URL(link.raw).searchParams.get('url')?.trim() ?? '');
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
};

export const takePendingInstalls = (pendingDeepLinks, type) => {
  const taken = [];
  for (let index = pendingDeepLinks.length - 1; index >= 0; index -= 1) {
    const link = pendingDeepLinks[index];
    if (link.type !== type) continue;
    pendingDeepLinks.splice(index, 1);
    const url = installLinkUrl(link);
    if (url) taken.unshift(url);
  }
  return taken;
};

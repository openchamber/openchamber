import { appOwnOrigins } from '@/lib/router/appOrigins';

export const findExternalLinkTarget = (
  target: EventTarget | null,
  ownOrigins: readonly string[],
): HTMLAnchorElement | null => {
  if (!(target instanceof Element)) {
    return null;
  }
  const anchor = target.closest('a[href]');
  if (!(anchor instanceof HTMLAnchorElement)) {
    return null;
  }
  if (anchor.hasAttribute('download')) {
    return null;
  }
  if (anchor.closest('[data-openchamber-open-system="true"]')) {
    return null;
  }
  if (anchor.getAttribute('data-openchamber-file-link') === 'true') {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(anchor.href);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }
  if (ownOrigins.includes(parsed.origin)) {
    return null;
  }
  return anchor;
};

const isPlainPrimaryClick = (event: MouseEvent): boolean => (
  event.button === 0
  && !event.metaKey
  && !event.ctrlKey
  && !event.altKey
  && !event.shiftKey
);

export const attachExternalLinkClicks = (open: (url: string) => void): (() => void) => {
  const handleClick = (event: MouseEvent) => {
    if (event.defaultPrevented || !isPlainPrimaryClick(event)) {
      return;
    }
    const anchor = findExternalLinkTarget(event.target, appOwnOrigins());
    if (!anchor) {
      return;
    }
    event.preventDefault();
    open(anchor.href);
  };
  document.addEventListener('click', handleClick);
  return () => document.removeEventListener('click', handleClick);
};
